{ pkgs, ... }:
{
  imports = [ ../node/devenv.nix ];

  packages = with pkgs; [
    emmet-language-server
    tailwindcss-language-server
    vscode-langservers-extracted
  ];

  enterShell = ''
    docker start redis
  '';
}
