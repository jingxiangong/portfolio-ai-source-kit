# Loaded only by the offline workflow test. No command makes network requests.
vercel() {
  printf '%s\0' "$@" >> cli-arguments
  printf '%s\n' "$VERCEL_TOKEN" > cli-token
  if [[ "$1" == 'promote' ]]; then
    return 0
  fi
  if [[ "$1" != 'deploy' || "${MOCK_DEPLOY_FAIL:-0}" == '1' ]]; then
    return 1
  fi
  while (( $# > 0 )); do
    case "$1" in
      --build-env|--env)
        name="$2"
        printf '%s\0%s\0' "$name" "${!name}" >> "cli-$1"
        shift
        ;;
    esac
    shift
  done
  printf '%s\n' "$MOCK_DEPLOY_URL"
}

curl() {
  printf '%s\0' "$@" > curl-arguments
  cat > curl-headers
  if [[ "${MOCK_SETUP_FAIL:-0}" == '1' ]]; then
    return 22
  fi
  while (( $# > 0 )); do
    if [[ "$1" == '--output' ]]; then
      printf '%s\n' "$MOCK_SETUP_PAGE" > "$2"
      return 0
    fi
    shift
  done
  return 1
}
