# Loaded only by the offline workflow test. No command makes network requests.
vercel() {
  printf '%s\0' "$@" >> cli-arguments
  printf '%s\n' "$VERCEL_TOKEN" > cli-token
  if [[ "$1" == 'api' ]]; then
    case "$2" in
      /v13/deployments/*)
        if [[ "${MOCK_CANDIDATE_INSPECT_FAIL:-0}" == '1' ]]; then
          echo 'untrusted Vercel API error' >&2
          return 1
        fi
        printf '%s\n' "$MOCK_STAGED_DEPLOYMENT"
        ;;
      /v10/projects/*/promote/*)
        [[ "${MOCK_PROMOTION_FAIL:-0}" != '1' ]]
        ;;
      /v9/projects/*\?rollbackInfo=true*)
        if [[ -n "${MOCK_FIRST_PROMOTION_STATUS:-}" && ! -f first-promotion-status ]]; then
          touch first-promotion-status
          printf '%s\n' "$MOCK_FIRST_PROMOTION_STATUS"
        else
          printf '%s\n' "$MOCK_PROMOTION_STATUS"
        fi
        ;;
      /v9/projects/*)
        if [[ "${MOCK_PROJECT_INSPECT_FAIL:-0}" == '1' ]]; then
          echo 'untrusted project API error' >&2
          return 1
        fi
        printf '%s\n' "$MOCK_ASSISTANT_PROJECT"
        ;;
      *) return 1 ;;
    esac
    return $?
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

sleep() {
  : # Promotion tests advance on the next status request.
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
      printf '%s' "${MOCK_SETUP_STATUS:-200}"
      return 0
    fi
    shift
  done
  return 1
}
