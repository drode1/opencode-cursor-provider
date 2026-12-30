#![forbid(unsafe_code)]

//! Pure Cursor provider policy shared by the JavaScript OpenCode adapter.
//!
//! The crate has no OpenCode, network, file-system, or UI dependency. It
//! isolates deterministic retry state, offline classification, and wire size
//! limits until OpenCode exposes a supported native plugin ABI.

/// Maximum combined inline image input accepted by the provider.
pub const MAX_CURSOR_IMAGE_INPUT_BYTES: u64 = 20 * 1024 * 1024;
/// Maximum serialized Run request accepted by the provider.
pub const MAX_RUN_BYTES: u64 = 50_000_000;
/// Maximum inline video accepted by the upstream agent protocol.
pub const MAX_INLINE_VIDEO_BYTES: u64 = 15 * 1024 * 1024;

/// How long one name-resolution/routing outage may hold a turn.
pub const OFFLINE_RETRY_WINDOW_MS: u64 = 3 * 60 * 60 * 1_000;
/// First offline retry backoff.
pub const OFFLINE_BASE_DELAY_MS: u64 = 500;
/// Maximum offline retry backoff.
pub const OFFLINE_MAX_DELAY_MS: u64 = 30_000;
/// Consecutive semantic-stall window before a retry is refused.
pub const SEMANTIC_STALL_WINDOW_MS: u64 = 180_000;

/// Provider attachment budgets passed to the host adapters.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct AttachmentLimits {
    pub max_request_bytes: u64,
    pub max_attachment_bytes: u64,
    pub max_inline_video_bytes: u64,
}

/// Returns the provider's fixed attachment budgets.
pub const fn attachment_limits() -> AttachmentLimits {
    AttachmentLimits {
        max_request_bytes: MAX_RUN_BYTES,
        max_attachment_bytes: MAX_CURSOR_IMAGE_INPUT_BYTES,
        max_inline_video_bytes: MAX_INLINE_VIDEO_BYTES,
    }
}

/// Failure origins used by the retry policy.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum FailureOrigin {
    LocalCancellation,
    Transport,
    Server,
    Protocol,
    Authentication,
}

/// Retry bucket selected for a provider failure.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RetryCategory {
    Server,
    Transport,
}

/// Selects the same retry bucket as the TypeScript adapter.
pub fn retry_category(origin: FailureOrigin, code: Option<&str>) -> RetryCategory {
    if origin == FailureOrigin::Transport && code != Some("CURSOR_READ_IDLE_TIMEOUT") {
        RetryCategory::Transport
    } else {
        RetryCategory::Server
    }
}

/// Whether a failure code is local evidence that the network is unreachable.
///
/// The caller may walk an error's cause chain; this pure function deliberately
/// receives one code and never handles or stores error objects.
pub fn offline_network_code(code: Option<&str>) -> Option<&'static str> {
    match code {
        Some("ENOTFOUND") => Some("ENOTFOUND"),
        Some("EAI_AGAIN") => Some("EAI_AGAIN"),
        Some("ENETDOWN") => Some("ENETDOWN"),
        Some("ENETUNREACH") => Some("ENETUNREACH"),
        Some("EHOSTDOWN") => Some("EHOSTDOWN"),
        Some("EHOSTUNREACH") => Some("EHOSTUNREACH"),
        _ => None,
    }
}

/// Full-jitter offline backoff, capped at 30 seconds.
pub fn offline_delay_ms(attempt: u32, random: f64) -> u64 {
    let ceiling = if attempt >= 6 {
        OFFLINE_MAX_DELAY_MS
    } else {
        OFFLINE_BASE_DELAY_MS << attempt
    };
    let random = if random.is_finite() {
        random.clamp(0.0, 1.0)
    } else {
        0.0
    };
    ((random * ceiling as f64).floor() as u64).max(1)
}

/// Mutable retry state for one logical user turn.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RetryBudget {
    pub server: u32,
    pub transport: u32,
    pub retries: u32,
    pub stall_started_at_ms: Option<u64>,
}

impl RetryBudget {
    /// Creates an unused turn budget.
    pub const fn new() -> Self {
        Self {
            server: 0,
            transport: 0,
            retries: 0,
            stall_started_at_ms: None,
        }
    }

    /// Reserves one retry or returns the number of the refused attempt.
    pub fn reserve_retry(
        &mut self,
        origin: FailureOrigin,
        code: Option<&str>,
        max_attempts: Option<u32>,
        endless: bool,
        now_ms: u64,
    ) -> Result<(), RetryExhausted> {
        let stalled = code == Some("CURSOR_SEMANTIC_IDLE_TIMEOUT");
        if !stalled {
            self.stall_started_at_ms = None;
        }

        if stalled
            && self
                .stall_started_at_ms
                .is_some_and(|started| now_ms.saturating_sub(started) >= SEMANTIC_STALL_WINDOW_MS)
        {
            return Err(RetryExhausted {
                attempts: self.retries.saturating_add(1),
                category: retry_category(origin, code),
                reason: RetryExhaustionReason::SemanticStallWindow,
            });
        }

        let category = retry_category(origin, code);
        let category_count = match category {
            RetryCategory::Server => self.server,
            RetryCategory::Transport => self.transport,
        };
        let category_limit = match category {
            RetryCategory::Server => 3,
            RetryCategory::Transport => 10,
        };
        let total_limit_reached =
            max_attempts.is_some_and(|limit| self.retries >= limit.saturating_sub(1));
        if !endless && (category_count >= category_limit || total_limit_reached) {
            return Err(RetryExhausted {
                attempts: self.retries.saturating_add(1),
                category,
                reason: if total_limit_reached {
                    RetryExhaustionReason::AttemptLimit
                } else {
                    RetryExhaustionReason::CategoryLimit
                },
            });
        }

        if stalled {
            self.stall_started_at_ms.get_or_insert(now_ms);
        }
        match category {
            RetryCategory::Server => self.server = self.server.saturating_add(1),
            RetryCategory::Transport => self.transport = self.transport.saturating_add(1),
        }
        self.retries = self.retries.saturating_add(1);
        Ok(())
    }
}

impl Default for RetryBudget {
    fn default() -> Self {
        Self::new()
    }
}

/// Reason a retry reservation was refused.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RetryExhaustionReason {
    CategoryLimit,
    AttemptLimit,
    SemanticStallWindow,
}

/// Details of a refused retry reservation.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct RetryExhausted {
    pub attempts: u32,
    pub category: RetryCategory,
    pub reason: RetryExhaustionReason,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attachment_limits_match_the_provider_wire_budgets() {
        assert_eq!(
            attachment_limits(),
            AttachmentLimits {
                max_request_bytes: 50_000_000,
                max_attachment_bytes: 20 * 1024 * 1024,
                max_inline_video_bytes: 15 * 1024 * 1024,
            }
        );
    }

    #[test]
    fn offline_codes_are_limited_to_name_resolution_and_routing() {
        for code in [
            "ENOTFOUND",
            "EAI_AGAIN",
            "ENETDOWN",
            "ENETUNREACH",
            "EHOSTDOWN",
            "EHOSTUNREACH",
        ] {
            assert_eq!(offline_network_code(Some(code)), Some(code));
        }
        for code in [
            "ECONNREFUSED",
            "ECONNRESET",
            "CURSOR_READ_IDLE_TIMEOUT",
            "CURSOR_SEMANTIC_IDLE_TIMEOUT",
        ] {
            assert_eq!(offline_network_code(Some(code)), None);
        }
        assert_eq!(offline_network_code(None), None);
    }

    #[test]
    fn offline_backoff_grows_and_caps() {
        assert_eq!(offline_delay_ms(0, 1.0), 500);
        assert_eq!(offline_delay_ms(1, 1.0), 1_000);
        assert_eq!(offline_delay_ms(5, 1.0), 16_000);
        assert_eq!(offline_delay_ms(6, 1.0), 30_000);
        assert_eq!(offline_delay_ms(20, 1.0), 30_000);
        assert_eq!(offline_delay_ms(0, 0.0), 1);
    }

    #[test]
    fn read_idle_is_server_retry_while_other_transport_failures_are_transport() {
        assert_eq!(
            retry_category(FailureOrigin::Transport, Some("CURSOR_READ_IDLE_TIMEOUT")),
            RetryCategory::Server
        );
        assert_eq!(
            retry_category(FailureOrigin::Transport, Some("ECONNRESET")),
            RetryCategory::Transport
        );
        assert_eq!(
            retry_category(FailureOrigin::Server, Some("unavailable")),
            RetryCategory::Server
        );
    }

    #[test]
    fn independent_server_and_transport_limits_match_the_adapter() {
        let mut budget = RetryBudget::new();
        for _ in 0..10 {
            budget
                .reserve_retry(FailureOrigin::Transport, Some("ECONNRESET"), None, false, 0)
                .unwrap();
        }
        for _ in 0..3 {
            budget
                .reserve_retry(FailureOrigin::Server, None, None, false, 0)
                .unwrap();
        }
        let transport =
            budget.reserve_retry(FailureOrigin::Transport, Some("ECONNRESET"), None, false, 0);
        assert_eq!(
            transport,
            Err(RetryExhausted {
                attempts: 14,
                category: RetryCategory::Transport,
                reason: RetryExhaustionReason::CategoryLimit,
            })
        );
        let server = budget.reserve_retry(FailureOrigin::Server, None, None, false, 0);
        assert_eq!(
            server,
            Err(RetryExhausted {
                attempts: 14,
                category: RetryCategory::Server,
                reason: RetryExhaustionReason::CategoryLimit,
            })
        );
    }

    #[test]
    fn explicit_attempt_limit_is_shared_across_categories() {
        let mut budget = RetryBudget::new();
        budget
            .reserve_retry(
                FailureOrigin::Transport,
                Some("ECONNRESET"),
                Some(2),
                false,
                0,
            )
            .unwrap();
        assert_eq!(
            budget.reserve_retry(FailureOrigin::Server, None, Some(2), false, 0),
            Err(RetryExhausted {
                attempts: 2,
                category: RetryCategory::Server,
                reason: RetryExhaustionReason::AttemptLimit,
            })
        );
    }

    #[test]
    fn endless_mode_keeps_stall_window_and_resets_after_other_failure() {
        let mut budget = RetryBudget::new();
        budget
            .reserve_retry(
                FailureOrigin::Transport,
                Some("CURSOR_SEMANTIC_IDLE_TIMEOUT"),
                None,
                true,
                100,
            )
            .unwrap();
        budget
            .reserve_retry(
                FailureOrigin::Transport,
                Some("CURSOR_SEMANTIC_IDLE_TIMEOUT"),
                None,
                true,
                180_099,
            )
            .unwrap();
        assert_eq!(
            budget.reserve_retry(
                FailureOrigin::Transport,
                Some("CURSOR_SEMANTIC_IDLE_TIMEOUT"),
                None,
                true,
                180_100,
            ),
            Err(RetryExhausted {
                attempts: 3,
                category: RetryCategory::Transport,
                reason: RetryExhaustionReason::SemanticStallWindow,
            })
        );
        budget
            .reserve_retry(FailureOrigin::Server, None, None, true, 180_101)
            .unwrap();
        budget
            .reserve_retry(
                FailureOrigin::Transport,
                Some("CURSOR_SEMANTIC_IDLE_TIMEOUT"),
                None,
                true,
                180_102,
            )
            .unwrap();
        assert_eq!(budget.stall_started_at_ms, Some(180_102));
    }
}
