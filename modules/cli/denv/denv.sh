usage() {
  cat <<'EOF'
Usage:
  denv <env>             Enter <env> directly (devenv shell)
  denv ref <env> [dir]   Write .envrc pointing at central <env>
  denv scaf <env> [dir]  Scaffold a project importing <env>
  denv list              List available environments
  denv help              Show this help

Environment overrides:
  DENV_ENVS_DIR          Central devenv directory
  DENV_CONFIG_URL        Flake URL written into scaffolded devenv.yaml (default: @CONFIG_URL@)
EOF
}

ENVS_DIR="${DENV_ENVS_DIR:-@ENVS_DIR@}"
CONFIG_URL="${DENV_CONFIG_URL:-@CONFIG_URL@}"

die() {
  printf 'denv: %s\n' "$*" >&2
  exit 1
}

list_envs() {
  local dir name
  for dir in "$ENVS_DIR"/*/; do
    [[ -f "$dir/devenv.nix" ]] || continue
    name="$(basename "$dir")"
    printf '%s\n' "$name"
  done | sort
}

require_env() {
  local env="${1:-}" available
  if [[ -z "$env" || "$env" == .* || ! "$env" =~ ^[A-Za-z0-9._-]+$ ]]; then
    die "invalid environment name: '$env'"
  fi
  if [[ ! -f "$ENVS_DIR/$env/devenv.nix" ]]; then
    available="$(list_envs | tr '\n' ' ')"
    die "unknown environment '$env'. Available: ${available% }"
  fi
}

env_ref() {
  local env="$1"
  printf 'path:%s/%s' "$ENVS_DIR" "$env"
}

cmd_list() {
  list_envs
}

cmd_enter() {
  if [[ $# -ne 1 ]]; then
    usage >&2
    exit 2
  fi
  local env="$1"
  require_env "$env"
  exec devenv shell --from "$(env_ref "$env")"
}

cmd_ref() {
  if [[ $# -lt 1 || $# -gt 2 ]]; then
    usage >&2
    exit 2
  fi
  local env="$1" dir="${2:-.}" ref
  require_env "$env"
  [[ -d "$dir" ]] || die "not a directory: $dir"
  if [[ -e "$dir/.envrc" ]]; then
    die "$dir/.envrc already exists"
  fi
  if [[ -e "$dir/devenv.nix" || -e "$dir/devenv.yaml" ]]; then
    die "$dir has devenv.nix/devenv.yaml; use 'denv scaf' or remove them"
  fi
  ref="$(env_ref "$env")"
  # shellcheck disable=SC2016
  {
    printf '%s\n' 'eval "$(devenv direnvrc)"'
    printf "use devenv --from '%s'\n" "$ref"
  } >"$dir/.envrc"
  (cd "$dir" && direnv allow)
}

cmd_scaf() {
  if [[ $# -lt 1 || $# -gt 2 ]]; then
    usage >&2
    exit 2
  fi
  local env="$1" dir="${2:-.}" f src_yaml line first
  require_env "$env"
  mkdir -p "$dir"
  for f in devenv.nix devenv.yaml .envrc; do
    if [[ -e "$dir/$f" ]]; then
      die "$dir/$f already exists"
    fi
  done
  src_yaml="$ENVS_DIR/$env/devenv.yaml"
  if [[ -f "$src_yaml" ]]; then
    first=1
    while IFS= read -r line || [[ -n "$line" ]]; do
      if (( first )); then
        [[ "$line" == "inputs:" ]] || die "unsupported $src_yaml: expected 'inputs:' first"
        first=0
      elif [[ -n "$line" && ! "$line" =~ ^[[:space:]] ]]; then
        die "unsupported top-level key in $src_yaml"
      fi
    done <"$src_yaml"
  fi
  {
    printf 'inputs:\n'
    if [[ -f "$src_yaml" ]]; then
      while IFS= read -r line || [[ -n "$line" ]]; do
        printf '%s\n' "$line"
      done < <(tail -n +2 "$src_yaml")
    else
      cat <<'EOF'
  nixpkgs:
    url: github:cachix/devenv-nixpkgs/rolling
EOF
    fi
    cat <<EOF
  nixos:
    url: ${CONFIG_URL}
    inputs:
      nixpkgs:
        follows: nixpkgs
EOF
  } >"$dir/devenv.yaml"
  cat >"$dir/devenv.nix" <<EOF
{ inputs, ... }:
{
  imports = [ inputs.nixos.modules.devenv.${env} ];
}
EOF
  # shellcheck disable=SC2016
  cat >"$dir/.envrc" <<'EOF'
eval "$(devenv direnvrc)"
use devenv
EOF
  (cd "$dir" && direnv allow)
}

case "${1:-}" in
  "" | -h | --help | help)
    usage
    ;;
  list | ls)
    shift
    if [[ $# -ne 0 ]]; then
      usage >&2
      exit 2
    fi
    cmd_list
    ;;
  ref)
    shift
    cmd_ref "$@"
    ;;
  scaf | scaffold)
    shift
    cmd_scaf "$@"
    ;;
  *)
    cmd_enter "$@"
    ;;
esac
