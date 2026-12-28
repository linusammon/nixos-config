{
  modules.nixos.system.nftables = _: {
    networking.nftables.enable = true;
  };
}
