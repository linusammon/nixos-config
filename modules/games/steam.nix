{
  modules.nixos.data.steam = _: {
    custom.persist.user.directories = [
      ".local/share/Steam"
    ];
  };

  modules.nixos.games.steam = _: {
    programs.steam.enable = true;
  };
}
