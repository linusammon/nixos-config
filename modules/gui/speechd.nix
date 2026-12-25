{
  modules.nixos.gui.speechd = _: {
    services.speechd.enable = false;
  };
}
