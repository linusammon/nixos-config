{
  inputs,
  lib,
  pkgs,
  env,
  plugin,
}:
let
  home = dir: {
    data = "$HOME/${dir}";
    esc-fn = x: ''"${x}"'';
  };
in
inputs.nix-wrapper-modules.wrappers.opencode.wrap {
  inherit pkgs;
  unsetVar = [
    "OPENCODE_CONFIG"
    "OPENCODE_TUI_CONFIG"
    "OPENCODE_CONFIG_CONTENT"
  ];
  env = env // {
    XDG_STATE_HOME = home ".local/state/opencode-sandbox";
    XDG_DATA_HOME = home ".local/share/opencode-sandbox";
    OPENCODE_SANDBOX_PLUGIN = "${plugin}/sandbox";
    OPENCODE_SANDBOX_SOCAT = "${pkgs.socat}/bin/socat";
    OPENCODE_SANDBOX_TOOLS = lib.makeBinPath [ pkgs.coreutils pkgs.findutils pkgs.bashNonInteractive ];
  };
  package = pkgs.opencode.overrideAttrs (old: {
    patches = (old.patches or [ ]) ++ [
      (pkgs.fetchpatch {
        name = "acp-command-streaming.patch";
        url = "https://github.com/anomalyco/opencode/commit/3e8b75ce9b01f84b2f1de80dcc4539c3aec28567.patch";
        hash = "sha256-+siWJzBaSnI+O4YFbei6iSib+WMDR79Py4NEtXUxdJg=";
        includes = [ "packages/cli/src/*" ];
      })
      ./src/sandbox/acp-permission-prompt.patch
      ./src/sandbox/sandbox-core.patch
    ];
  });
  settings = import ./_settings.nix {
    inherit lib;
    plugin = "${plugin}/sandbox";
  };
}
