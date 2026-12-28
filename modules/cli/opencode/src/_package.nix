{
  inputs,
  lib,
  pkgs,
  env,
  wrapped,
  src,
}:
let
  # Without these the program would take settings, and code to preload, from whatever folder it is started in.
  cli = pkgs.stdenv.mkDerivation {
    name = "opencode-sandbox-cli";
    inherit src;
    nativeBuildInputs = [ pkgs.bun ];
    buildPhase = ''
      bun build cli.ts --compile --outfile opencode-sandbox \
        --no-compile-autoload-bunfig --no-compile-autoload-dotenv \
        --no-compile-autoload-tsconfig --no-compile-autoload-package-json
    '';
    installPhase = "install -Dm755 opencode-sandbox $out/bin/opencode-sandbox";
    # Stripping drops the program appended to Bun.
    dontStrip = true;
  };
  run = "${cli}/bin/opencode-sandbox";
  exports = lib.concatLines (lib.mapAttrsToList (name: value: "export ${name}=${lib.escapeShellArg value}") env);
  opencode = pkgs.writeShellScriptBin "opencode" ''
    ${exports}
    export OPENCODE_SANDBOX_OWNER=$$
    mapfile -d "" launch < <(${run} launch "$@")
    wait $! || exit
    if [[ ''${launch[0]-} == acp ]]; then
      exec ${run} acp ${wrapped}/bin/opencode "$@"
    fi
    if ((''${#launch[@]})); then
      cd "''${launch[0]}" || exit
      set -- "''${launch[@]:1}"
    fi
    exec ${wrapped}/bin/opencode "$@"
  '';
  review = pkgs.writeShellScriptBin "review" ''
    ${exports}
    PATH=${inputs.tuicr.packages.${pkgs.stdenv.hostPlatform.system}.tuicr}/bin:$PATH
    exec ${run} review "$@"
  '';
in
pkgs.symlinkJoin {
  name = "opencode-sandbox";
  paths = [
    opencode
    review
  ];
  meta.mainProgram = "opencode";
}
