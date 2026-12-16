{ pkgs, ... }:
{
  packages = with pkgs; [
    marksman
    nil
    nixd
    nixfmt
    taplo
    yaml-language-server
  ];
}
