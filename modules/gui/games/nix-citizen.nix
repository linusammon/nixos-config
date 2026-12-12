{ inputs, ... }: {
  modules.nixos.gui.games.nix-citizen = { pkgs, ... }: {
    environment.systemPackages = with pkgs; [
      inputs.nix-citizen.packages.${system}.rsi-launcher
    ];
  };
}
