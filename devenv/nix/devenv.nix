{ pkgs, ... }:
{
  imports = [ ../base/devenv.nix ];

  packages = with pkgs; [
    deadnix
    statix
    vulnix
  ];
}
