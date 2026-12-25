{ inputs, ... }:
{
  modules.nixos.system.determinate =
    { pkgs, ... }:
    {
      nix = {
        package = inputs.determinate-nix.packages.${pkgs.stdenv.hostPlatform.system}.default;
        # Evaluate in parallel on all cores.
        settings.eval-cores = 0;
      };
    };
}
