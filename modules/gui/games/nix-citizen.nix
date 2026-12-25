{ inputs, ... }: {
  modules.nixos.gui.games.nix-citizen = { pkgs, ... }: {
    nixpkgs.overlays = [ inputs.nix-citizen.overlays.default ];

    environment.systemPackages = [
      pkgs.rsi-launcher
    ];
  };
}
