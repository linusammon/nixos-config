{ self, inputs, ... }:
let
  qutebrowserPkg =
    pkgs:
    inputs.nix-wrapper-modules.lib.wrapPackage {
      inherit pkgs;
      package = pkgs.qutebrowser;
      constructFiles.config = {
        relPath = "qutebrowser/config.py";
        content = import ./_config.nix { inherit (self.theme) colors; };
      };
      flags = {
        "--config-py" = "${placeholder "out"}/qutebrowser/config.py";
        "--qt-flag" = "disable-gpu-compositing";
      };
    };
in
{
  packages = self.lib.perSystem (pkgs: {
    qutebrowser = qutebrowserPkg pkgs;
  });

  modules.nixos.gui.qutebrowser =
    { pkgs, ... }:
    let
      pkg = qutebrowserPkg pkgs;
    in
    {
      environment.systemPackages = [ pkg ];

      custom.persist.user.directories = [
        ".config/qutebrowser"
        ".cache/qutebrowser"
        ".local/share/qutebrowser"
      ];
    };
}
