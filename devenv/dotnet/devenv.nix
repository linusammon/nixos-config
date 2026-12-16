{ pkgs, ... }:
{
  imports = [ ../base/devenv.nix ];

  languages.dotnet = {
    enable = true;
    package = pkgs.dotnet-sdk;
  };

  packages = with pkgs; [
    csharpier
    netcoredbg
    roslyn-ls
  ];
}
