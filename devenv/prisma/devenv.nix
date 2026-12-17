{
  pkgs,
  lib,
  ...
}:
{
  imports = [ ../node/devenv.nix ];

  packages = with pkgs; [ openssl ];

  env = {
    PRISMA_SCHEMA_ENGINE_BINARY = lib.getExe pkgs.prisma-engines_7;
    PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING = 1;
  };
}
