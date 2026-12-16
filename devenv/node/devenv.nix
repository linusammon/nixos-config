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
    prettier
    tailwindcss-language-server
    typescript-language-server
    vscode-langservers-extracted
  ];
}
