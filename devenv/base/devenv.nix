{ pkgs, ... }:
{
  packages = with pkgs; [
    deadnix
    lefthook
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
