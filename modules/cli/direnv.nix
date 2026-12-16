{
  modules.nixos.cli.direnv = _: {
    programs.direnv = {
      enable = true;
      silent = true;
      nix-direnv.enable = true;
    };

    custom.persist.user.directories = [ ".local/share/direnv" ];
  };
}
