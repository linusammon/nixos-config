{ pkgs, ... }:
{
  packages = with pkgs; [
    deadnix
    marksman
    nil
    nixd
    nixfmt
    prettier
    statix
    taplo
    vulnix
    yaml-language-server
  ];
}
