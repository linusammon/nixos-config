{ pkgs, ... }:
{
  imports = [ ../base/devenv.nix ];

  languages.python = {
    enable = true;
    venv.enable = true;
  };

  packages = with pkgs; [
    pyright
    ruff
  ];
}
