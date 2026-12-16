{ pkgs, ... }:
{
  packages = with pkgs; [
    marksman
    taplo
    yaml-language-server
  ];
}
