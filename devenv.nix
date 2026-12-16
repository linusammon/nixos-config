{ pkgs, ... }:
{
  packages = with pkgs; [
    nixd
    nil
    nixfmt
    deadnix
    statix
    vulnix
  ];
}
