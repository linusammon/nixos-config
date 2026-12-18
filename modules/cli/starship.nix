{
  self,
  inputs,
  lib,
  ...
}:
{
  packages = self.lib.perSystem (pkgs: {
    starship = inputs.nix-wrapper-modules.wrappers.starship.wrap {
      inherit pkgs;
      settings = {
        add_newline = false;
        line_break.disabled = true;
        nix_shell.symbol = "❄  ";
        command_timeout = 5000;
      };
    };
  });

  modules.nixos.cli.starship =
    { pkgs, ... }:
    let
      pkg = self.packages.${pkgs.stdenv.hostPlatform.system}.starship;
    in
    {
      environment.systemPackages = [ pkg ];

      programs.fish.promptInit = ''
        if test "$TERM" != dumb
          ${lib.getExe pkg} init fish | source
        end
      '';
    };
}
