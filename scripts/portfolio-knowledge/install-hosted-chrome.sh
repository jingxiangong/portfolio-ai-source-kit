#!/usr/bin/env bash
set -euo pipefail
umask 077

# Versioned Google Linux archives. Verify the complete Debian package before
# extracting the browser. Package install scripts never run in the build.
version=158.0.8127.107
case "$(uname -m)" in
  x86_64) arch=amd64; digest=fad824640cf22c30d0107952e4fa725da307e249e3401ffce67106e9229d6c78 ;;
  aarch64) arch=arm64; digest=5219b93ae567c8ccc4e80626d1c5f959147222caee961b8efa6bd2f60f1b9fa5 ;;
  *) echo "Unsupported Linux architecture for Hosted capture" >&2; exit 1 ;;
esac

cache="${HOME:?}/.cache/portfolio-ai-capture"
directory="$cache/$version-$arch"
mkdir -p "$cache"
if [[ ! -x "$directory/chrome" ]]; then
  staging=$(mktemp -d "$cache/.install-XXXXXXXX")
  trap 'rm -rf -- "$staging"' EXIT
  archive="google-chrome-stable_${version}-1_${arch}.deb"
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --max-time 180 --retry 2 --max-filesize 268435456 --output "$staging/chrome.deb" \
    "https://dl.google.com/linux/chrome/deb/pool/main/g/google-chrome-stable/$archive"
  printf '%s  %s\n' "$digest" "$staging/chrome.deb" | sha256sum --check --status
  # bsdtar is part of Vercel's AL2023 build image. GNU ar and tar cover
  # Debian/Ubuntu build hosts and CI.
  if command -v bsdtar >/dev/null; then
    bsdtar -xOf "$staging/chrome.deb" data.tar.xz | bsdtar -xf - -C "$staging" ./opt/google/chrome
  else
    ar p "$staging/chrome.deb" data.tar.xz | tar -xJf - -C "$staging" ./opt/google/chrome
  fi
  chmod u-s,g-s "$staging/opt/google/chrome/chrome-sandbox"
  # Publish only a complete directory. A concurrent build can win this rename.
  mv -T "$staging/opt/google/chrome" "$directory" || [[ -x "$directory/chrome" ]]
fi

if ! actual=$("$directory/chrome" --version); then
  ldd "$directory/chrome" >&2
  exit 1
fi
if [[ "${actual% }" != "Google Chrome $version" ]]; then
  echo "Unexpected Hosted capture browser version: $actual" >&2
  exit 1
fi
printf '%s\n' "$directory/chrome"
