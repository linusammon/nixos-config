{
  self,
  inputs,
  lib,
  ...
}:
{
  packages = self.lib.perSystem (pkgs: {
    zeditor =
      let
        config = pkgs.linkFarm "zeditor-config" {
          "settings.json" = pkgs.writeText "settings.json" (
            builtins.toJSON (
              lib.recursiveUpdate (import ./_settings.nix { inherit (self.theme) fonts; }) (import ./_langs.nix)
            )
          );
          "keymap.json" = pkgs.writeText "keymap.json" (builtins.toJSON (import ./_keymap.nix));
          "themes/base16.json" = pkgs.writeText "base16.json" (
            builtins.toJSON (import ./_theme.nix { inherit (self.theme) colors; })
          );
        };
      in
      inputs.nix-wrapper-modules.lib.wrapPackage {
        inherit pkgs;
        package = pkgs.zed-editor.overrideAttrs (old: {
          patches = (old.patches or [ ]) ++ [ ./terminal-buffer.patch ];
        });
        env.ZED_ALLOW_EMULATED_GPU = "1";
        runShell = [
          ''
            zed_data="''${XDG_DATA_HOME:-$HOME/.local/share}/zed"
            mkdir -p "$zed_data/config/themes"
            ln -sfn ${config}/settings.json "$zed_data/config/settings.json"
            ln -sfn ${config}/keymap.json "$zed_data/config/keymap.json"
            ln -sfn ${config}/themes/base16.json "$zed_data/config/themes/base16.json"
            set -- --user-data-dir "$zed_data" "$@"
          ''
        ];
      };
  });

  modules.nixos.gui.zeditor =
    { pkgs, lib, ... }:
    let
      pkg = self.packages.${pkgs.stdenv.hostPlatform.system}.zeditor;

      prettier-project = pkgs.writeShellScriptBin "prettier-project" ''
        dir=$PWD
        while [ "$dir" != / ]; do
          if [ -x "$dir/node_modules/.bin/prettier" ]; then
            exec "$dir/node_modules/.bin/prettier" "$@"
          fi
          dir=$(dirname "$dir")
        done
        exec prettier "$@"
      '';
    in
    {
      environment.systemPackages = [
        pkg
        prettier-project
      ];

      custom.keybinds."Mod+Shift+E".spawn = lib.getExe pkg;

      custom.persist.user.directories = [
        ".cache/zed"
        ".local/share/zed"
      ];
    };
}
