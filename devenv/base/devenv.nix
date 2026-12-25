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
    yaml-language-server
  ];
}
