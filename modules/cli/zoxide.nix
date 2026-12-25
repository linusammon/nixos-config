{
  modules.nixos.cli.zoxide = _: {
    programs.zoxide = {
      enable = true;
      flags = [ "--cmd cd" ];
    };

    custom.persist.user.directories = [ ".local/share/zoxide" ];
  };
}
