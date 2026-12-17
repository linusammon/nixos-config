{ lib, ... }:
let
  devenvDir = ../../../devenv;
  envNames = builtins.attrNames (
    lib.filterAttrs (
      name: type: type == "directory" && builtins.pathExists (devenvDir + "/${name}/devenv.nix")
    ) (builtins.readDir devenvDir)
  );
in
{
  modules.devenv = lib.genAttrs envNames (name: devenvDir + "/${name}/devenv.nix");
}
