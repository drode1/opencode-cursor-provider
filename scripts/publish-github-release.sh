#!/usr/bin/env bash
# Attach a verified package archive to the GitHub release of its tag.
#
#   GH_TOKEN=... GH_REPO=owner/repo scripts/publish-github-release.sh <tag> <archive.tgz>
#
# Safe to rerun. The release stays a draft until the archive is attached, and
# an archive already published is never overwritten.
set -euo pipefail

tag="${1:?tag}"
archive="${2:?archive}"
repo="${GH_REPO:?GH_REPO}"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || { echo "Недопустимый тег: $tag" >&2; exit 1; }
test -f "$archive"
name="$(basename "$archive")"
digest="sha256:$(node -e 'const fs=require("node:fs"), crypto=require("node:crypto"); process.stdout.write(crypto.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex"))' "$archive")"
notes="Пакет для установки: \`$name\`.

SHA-256: \`${digest#sha256:}\`"

# The list includes drafts, and an API failure stops here instead of reading as
# a missing release.
drafts="$(gh api --paginate "repos/$repo/releases?per_page=100" --jq ".[] | select(.tag_name == \"$tag\") | .draft")"
case "$drafts" in
  "")
    gh release create "$tag" --verify-tag --draft --title "Релиз $tag" --notes "$notes"
    drafts=true
    ;;
  true | false) ;;
  *)
    echo "Для тега $tag найдено несколько релизов; удалите лишние и повторите запуск." >&2
    exit 1
    ;;
esac

if [[ "$drafts" == true ]]; then
  # Nothing is public yet: replace whatever an interrupted run left behind,
  # and publish with notes that describe this archive, not an older draft's.
  gh release upload "$tag" "$archive" --clobber
  gh release edit "$tag" --draft=false --title "Релиз $tag" --notes "$notes"
  echo "Релиз $tag опубликован: $name ($digest)"
  exit 0
fi

published="$(gh release view "$tag" --json assets --jq ".assets[] | select(.name == \"$name\") | .digest")"
if [[ -z "$published" ]]; then
  gh release upload "$tag" "$archive"
  echo "Архив $name добавлен в релиз $tag ($digest)"
elif [[ "$published" == "$digest" ]]; then
  echo "Архив $name уже опубликован в релизе $tag, изменений нет."
else
  echo "В релизе $tag уже есть другой $name ($published, собран $digest). Опубликованный архив не заменяется." >&2
  exit 1
fi
