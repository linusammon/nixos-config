{ inputs, ... }: {
  modules.nixos.gui.games.nix-citizen = { pkgs, ... }: {
    environment.systemPackages = [
      inputs.nix-citizen.packages.${pkgs.stdenv.hostPlatform.system}.rsi-launcher
    ];
  };
}
