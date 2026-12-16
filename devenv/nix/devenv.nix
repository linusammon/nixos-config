{ pkgs, ... }:
{
  imports = [ ../base/devenv.nix ];

  packages = with pkgs; [
    deadnix
    nil
    nixd
    nixfmt
    statix
    vulnix
  ];
}
