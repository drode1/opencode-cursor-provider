#![forbid(unsafe_code)]

use cursor_provider_core::{
    AttachmentLimits, FailureOrigin, RetryBudget, attachment_limits, offline_delay_ms,
    offline_network_code, retry_category,
};
use std::io::{self, BufRead, Write};

const PROTOCOL: &str = "v1";
const BASE64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn main() {
    let stdin = io::stdin();
    let mut stdout = io::BufWriter::new(io::stdout().lock());
    for line in stdin.lock().lines() {
        let response = match line {
            Ok(line) => handle_request(&line),
            Err(_) => error_response("invalid UTF-8 request"),
        };
        let _ = writeln!(stdout, "{response}");
        let _ = stdout.flush();
    }
}

fn handle_request(line: &str) -> String {
    let mut fields = line.split('\t');
    if fields.next() != Some(PROTOCOL) {
        return error_response("unsupported protocol");
    }
    let Some(command) = fields.next() else {
        return error_response("missing command");
    };
    match command {
        "ping" => ping(fields),
        "retry-category" => retry_category_request(fields),
        "offline-code" => offline_code_request(fields),
        "offline-delay" => offline_delay_request(fields),
        "retry-reserve" => retry_reserve_request(fields),
        "limits" => limits(fields),
        _ => error_response("unsupported command"),
    }
}

fn ping<'a>(mut fields: impl Iterator<Item = &'a str>) -> String {
    if fields.next().is_some() {
        return error_response("unexpected ping fields");
    }
    let limits = attachment_limits();
    ok_response(
        "ping",
        &[
            "ready".to_string(),
            limits.max_request_bytes.to_string(),
            limits.max_attachment_bytes.to_string(),
            limits.max_inline_video_bytes.to_string(),
            cursor_provider_core::OFFLINE_RETRY_WINDOW_MS.to_string(),
        ],
    )
}

fn limits<'a>(mut fields: impl Iterator<Item = &'a str>) -> String {
    if fields.next().is_some() {
        return error_response("unexpected limits fields");
    }
    let AttachmentLimits {
        max_request_bytes,
        max_attachment_bytes,
        max_inline_video_bytes,
    } = attachment_limits();
    ok_response(
        "limits",
        &[
            max_request_bytes.to_string(),
            max_attachment_bytes.to_string(),
            max_inline_video_bytes.to_string(),
            cursor_provider_core::OFFLINE_RETRY_WINDOW_MS.to_string(),
        ],
    )
}

fn retry_category_request<'a>(mut fields: impl Iterator<Item = &'a str>) -> String {
    let Some(origin) = parse_origin(fields.next()) else {
        return error_response("invalid failure origin");
    };
    let Some(code) = parse_optional_text(fields.next()) else {
        return error_response("invalid failure code");
    };
    if fields.next().is_some() {
        return error_response("unexpected retry category fields");
    }
    ok_response(
        "retry-category",
        &[match retry_category(origin, code.as_deref()) {
            cursor_provider_core::RetryCategory::Server => "server".to_string(),
            cursor_provider_core::RetryCategory::Transport => "transport".to_string(),
        }],
    )
}

fn offline_code_request<'a>(mut fields: impl Iterator<Item = &'a str>) -> String {
    let Some(code) = parse_optional_text(fields.next()) else {
        return error_response("invalid network code");
    };
    if fields.next().is_some() {
        return error_response("unexpected offline code fields");
    }
    ok_response(
        "offline-code",
        &[offline_network_code(code.as_deref())
            .map(|value| encode_base64(value.as_bytes()))
            .unwrap_or_else(|| "-".to_string())],
    )
}

fn offline_delay_request<'a>(mut fields: impl Iterator<Item = &'a str>) -> String {
    let Some(attempt) = parse_u32(fields.next()) else {
        return error_response("invalid offline attempt");
    };
    let Some(random) = fields.next().and_then(|value| value.parse::<f64>().ok()) else {
        return error_response("invalid offline random value");
    };
    if fields.next().is_some() {
        return error_response("unexpected offline delay fields");
    }
    ok_response(
        "offline-delay",
        &[offline_delay_ms(attempt, random).to_string()],
    )
}

fn retry_reserve_request<'a>(mut fields: impl Iterator<Item = &'a str>) -> String {
    let Some(server) = parse_u32(fields.next()) else {
        return error_response("invalid server retry count");
    };
    let Some(transport) = parse_u32(fields.next()) else {
        return error_response("invalid transport retry count");
    };
    let Some(retries) = parse_u32(fields.next()) else {
        return error_response("invalid total retry count");
    };
    let Some(stall_started_at) = parse_optional_u64(fields.next()) else {
        return error_response("invalid stall start time");
    };
    let Some(origin) = parse_origin(fields.next()) else {
        return error_response("invalid failure origin");
    };
    let Some(code) = parse_optional_text(fields.next()) else {
        return error_response("invalid failure code");
    };
    let Some(max_attempts) = parse_optional_u32(fields.next()) else {
        return error_response("invalid maximum attempts");
    };
    let Some(endless) = parse_bool(fields.next()) else {
        return error_response("invalid endless retry flag");
    };
    let Some(now_ms) = parse_u64(fields.next()) else {
        return error_response("invalid current time");
    };
    if fields.next().is_some() {
        return error_response("unexpected retry reserve fields");
    }

    let mut budget = RetryBudget {
        server,
        transport,
        retries,
        stall_started_at_ms: stall_started_at,
    };
    let result = budget.reserve_retry(origin, code.as_deref(), max_attempts, endless, now_ms);
    match result {
        Ok(()) => ok_response("retry-reserve", &retry_state_fields(&budget)),
        Err(error) => format!(
            "{PROTOCOL}\tretry-exhausted\t{}\t{}\t{}\t{}",
            error.attempts,
            match error.category {
                cursor_provider_core::RetryCategory::Server => "server",
                cursor_provider_core::RetryCategory::Transport => "transport",
            },
            match error.reason {
                cursor_provider_core::RetryExhaustionReason::CategoryLimit => "category-limit",
                cursor_provider_core::RetryExhaustionReason::AttemptLimit => "attempt-limit",
                cursor_provider_core::RetryExhaustionReason::SemanticStallWindow => "stall-window",
            },
            retry_state_fields(&budget).join("\t"),
        ),
    }
}

fn retry_state_fields(budget: &RetryBudget) -> Vec<String> {
    vec![
        budget.server.to_string(),
        budget.transport.to_string(),
        budget.retries.to_string(),
        budget
            .stall_started_at_ms
            .map(|value| value.to_string())
            .unwrap_or_else(|| "-".to_string()),
    ]
}

fn parse_origin(value: Option<&str>) -> Option<FailureOrigin> {
    match value? {
        "local-cancel" => Some(FailureOrigin::LocalCancellation),
        "transport" => Some(FailureOrigin::Transport),
        "server" => Some(FailureOrigin::Server),
        "protocol" => Some(FailureOrigin::Protocol),
        "auth" => Some(FailureOrigin::Authentication),
        _ => None,
    }
}

fn parse_bool(value: Option<&str>) -> Option<bool> {
    match value? {
        "0" => Some(false),
        "1" => Some(true),
        _ => None,
    }
}

fn parse_optional_text(value: Option<&str>) -> Option<Option<String>> {
    let value = value?;
    if value == "-" {
        Some(None)
    } else {
        decode_text(value).ok().map(Some)
    }
}

fn parse_optional_u32(value: Option<&str>) -> Option<Option<u32>> {
    let value = value?;
    if value == "-" {
        Some(None)
    } else {
        value.parse::<u32>().ok().map(Some)
    }
}

fn parse_optional_u64(value: Option<&str>) -> Option<Option<u64>> {
    let value = value?;
    if value == "-" {
        Some(None)
    } else {
        value.parse::<u64>().ok().map(Some)
    }
}

fn parse_u32(value: Option<&str>) -> Option<u32> {
    value?.parse::<u32>().ok()
}

fn parse_u64(value: Option<&str>) -> Option<u64> {
    value?.parse::<u64>().ok()
}

fn ok_response(command: &str, fields: &[String]) -> String {
    let mut output = format!("{PROTOCOL}\tok\t{command}");
    for field in fields {
        output.push('\t');
        output.push_str(field);
    }
    output
}

fn error_response(message: &str) -> String {
    format!("{PROTOCOL}\terror\t{}", encode_base64(message.as_bytes()))
}

fn decode_text(value: &str) -> Result<String, ()> {
    String::from_utf8(decode_base64(value).ok_or(())?).map_err(|_| ())
}

fn encode_base64(bytes: &[u8]) -> String {
    let mut output = String::new();
    for chunk in bytes.chunks(3) {
        let first = chunk[0];
        output.push(BASE64[(first >> 2) as usize] as char);
        output.push(
            BASE64[((first & 0b11) << 4 | chunk.get(1).copied().unwrap_or(0) >> 4) as usize]
                as char,
        );
        if let Some(second) = chunk.get(1) {
            output.push(
                BASE64[((second & 0b1111) << 2 | chunk.get(2).copied().unwrap_or(0) >> 6) as usize]
                    as char,
            );
        } else {
            output.push('=');
        }
        if let Some(third) = chunk.get(2) {
            output.push(BASE64[(third & 0b111111) as usize] as char);
        } else {
            output.push('=');
        }
    }
    output
}

fn decode_base64(value: &str) -> Option<Vec<u8>> {
    if value.is_empty() || !value.len().is_multiple_of(4) {
        return if value.is_empty() {
            Some(Vec::new())
        } else {
            None
        };
    }
    let mut output = Vec::new();
    for (index, chunk) in value.as_bytes().chunks(4).enumerate() {
        let last = index + 1 == value.len() / 4;
        let first = base64_value(chunk[0])?;
        let second = base64_value(chunk[1])?;
        let third = if chunk[2] == b'=' {
            if chunk[3] != b'=' || !last {
                return None;
            }
            0
        } else {
            base64_value(chunk[2])?
        };
        let fourth = if chunk[3] == b'=' {
            if !last {
                return None;
            }
            0
        } else {
            base64_value(chunk[3])?
        };
        output.push((first << 2) | (second >> 4));
        if chunk[2] != b'=' {
            output.push((second << 4) | (third >> 2));
        }
        if chunk[3] != b'=' {
            output.push((third << 6) | fourth);
        }
    }
    Some(output)
}

fn base64_value(value: u8) -> Option<u8> {
    match value {
        b'A'..=b'Z' => Some(value - b'A'),
        b'a'..=b'z' => Some(value - b'a' + 26),
        b'0'..=b'9' => Some(value - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::handle_request;

    #[test]
    fn ping_exposes_rust_policy() {
        let response = handle_request("v1\tping");
        assert!(response.starts_with("v1\tok\tping\tready\t"));
        assert!(response.contains("\t20971520\t"));
    }

    #[test]
    fn retry_reserve_returns_updated_state_and_exhaustion() {
        let response =
            handle_request("v1\tretry-reserve\t0\t0\t0\t-\ttransport\tRU5DT05OUkVTRVQ=\t-\t0\t0");
        assert_eq!(response, "v1\tok\tretry-reserve\t0\t1\t1\t-");

        let exhausted = handle_request(
            "v1\tretry-reserve\t10\t10\t10\t-\ttransport\tRU5DT05OUkVTRVQ=\t-\t0\t0",
        );
        assert!(
            exhausted
                .starts_with("v1\tretry-exhausted\t11\ttransport\tcategory-limit\t10\t10\t10\t-")
        );
    }
}
