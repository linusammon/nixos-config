{ pkgs, ... }:
{
  imports = [ ../base/devenv.nix ];

  languages.dotnet = {
    enable = true;
    package = pkgs.dotnet-sdk_11;
  };

  packages = with pkgs; [
    csharpier
    netcoredbg
    roslyn-ls
  ];
}
