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
    package-version-server
    typescript-language-server
  ];
}
