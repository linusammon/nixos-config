{ pkgs, ... }:
{
  packages = with pkgs; [
    marksman
    nil
    nixd
    nixfmt
    prettier
    taplo
    yaml-language-server
  ];
}
