{ pkgs, ... }:
{
  imports = [ ../base/devenv.nix ];

  languages.rust = {
    enable = true;
    channel = "stable";
  };

  packages = [ pkgs.cargo-watch ];
}
