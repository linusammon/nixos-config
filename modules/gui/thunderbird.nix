{
  modules.nixos.gui.thunderbird = { pkgs, ... }: {
    programs.thunderbird = {
      enable = true;
      package = pkgs.thunderbird-bin;
    };

    custom.persist.user.directories = [
      ".thunderbird"
    ];
  };
}
