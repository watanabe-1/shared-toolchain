#!/usr/bin/env bash
set -euo pipefail

toolchain_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
aqua_version="$(tr -d '\r\n' < "$toolchain_dir/.aqua-version")"
[[ "$aqua_version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Invalid .aqua-version' >&2; exit 1; }
installer="$(mktemp)"
trap 'rm -f -- "$installer"' EXIT
# Same immutable installer revision as the initial CI Action (v4.0.4).
curl --fail --silent --show-error --location \
  https://raw.githubusercontent.com/aquaproj/aqua-installer/11dd79b4e498d471a9385aa9fb7f62bb5f52a73c/aqua-installer \
  --output "$installer"
bash "$installer" -v "$aqua_version"
