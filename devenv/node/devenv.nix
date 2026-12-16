{ pkgs, ... }:
{
  imports = [ ../base/devenv.nix ];

  languages = {
    javascript = {
      enable = true;
      npm.enable = true;
    };
    typescript.enable = true;
  };

  packages = with pkgs; [
    emmet-language-server
    package-version-server
    tailwindcss-language-server
    typescript-language-server
    vscode-langservers-extracted
  ];
}
