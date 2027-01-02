{ inputs, ... }:
{
  modules.nixos.gui.pollen =
    { pkgs, args, ... }:
    let
      packages = inputs.pollen.packages.${pkgs.stdenv.hostPlatform.system};
    in
    {
      imports = [ inputs.pollen.nixosModules.pollen-login ];

      programs.umbriel = {
        enable = true;
        package = packages.umbriel;
        portalPackage = packages.xdg-desktop-portal-umbriel;
      };

      environment.systemPackages = [
        packages.pollen-session
        packages.pollen-desktop
        packages.pollen-settings
        packages.luciole
      ];

      services = {
        displayManager = {
          pollen-login.enable = true;
          sessionPackages = [ packages.pollen-session ];
          defaultSession = "pollen";
        };

        xserver.xkb.layout = args.keyMap;

        pipewire.enable = true;
        gvfs.enable = true;
        udisks2.enable = true;
        gnome = {
          gnome-keyring.enable = true;
          gcr-ssh-agent.enable = false;
        };
      };

      systemd.packages = [ packages.pollen-session ];

      xdg.portal = {
        configPackages = [ packages.pollen-session ];
        extraPortals = [
          packages.pollen-desktop
          packages.luciole
        ];
      };

      security.polkit.enablePkexecWrapper = true;

      custom.persist.user.directories = [
        ".config/pollen"
        ".config/umbriel"
        ".config/luciole"
        ".config/gtk-3.0"
        ".local/state/luciole"
        ".local/state/pollen"
        ".local/state/umbriel"
        ".local/share/keyrings"
      ];
    };
}
