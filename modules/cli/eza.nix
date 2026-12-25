{ self, inputs, ... }:
let
  ezaPkg =
    pkgs:
    inputs.nix-wrapper-modules.lib.wrapPackage {
      inherit pkgs;
      package = pkgs.eza;
      flags = {
        "--icons" = true;
        "--group-directories-first" = true;
        "--hyperlink" = true;
        "--no-user" = true;
        "--time-style" = "+%Y-%m-%d %H:%M";
      };
    };
in
{
  packages = self.lib.perSystem (pkgs: {
    eza = ezaPkg pkgs;
  });

  modules.nixos.cli.eza = { pkgs, ... }: {
    environment = {
      systemPackages = [ (ezaPkg pkgs) ];

      shellAliases = {
        ls = "eza";
        ll = "eza -l";
        la = "eza -a";
        lla = "eza -la";
        lt = "eza --tree";
      };
    };
  };
}
