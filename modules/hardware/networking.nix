{
  modules.nixos.hardware.networking = { args, ... }: {
    networking.networkmanager.enable = true;
    # Nix builds may only ask a resolver on loopback, see cli/opencode.
    services.resolved.enable = true;

    users.users.${args.user}.extraGroups = [ "networkmanager" ];
  };
}
