{
  modules.nixos.data.lutris = _: {
    custom.persist.user.directories = [
      ".config/lutris"
      "Games"
    ];
  };

  modules.nixos.games.lutris = { pkgs, ... }: {
    environment.systemPackages = [ pkgs.lutris ];
  };
}
