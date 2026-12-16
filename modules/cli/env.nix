{
  modules.nixos.cli.env =
    { pkgs, args, ... }:
    let
      envs = "/home/${args.user}/Projects/nixos-config/devenv";
    in
    {
      environment.systemPackages = [ pkgs.devenv ];

      programs.direnv = {
        enable = true;
        silent = true;
        nix-direnv.enable = true;
        settings.whitelist.prefix = [ "/home/${args.user}/Projects" ];
      };

      programs.fish.interactiveShellInit = ''
        function devenv --wraps devenv --description "devenv with centralized environments"
          if test "$argv[1]" = init; and test (count $argv) -eq 2; and test -d ${envs}/$argv[2]
            if test -e .envrc
              echo ".envrc already exists" >&2
              return 1
            end
            printf '%s\n' 'eval "$(devenv direnvrc)"' "use devenv --from path:${envs}/$argv[2]" > .envrc
            and direnv allow
          else if test "$argv[1]" = init; and test (count $argv) -eq 1
            command devenv init --include-envrc
            and direnv allow
          else
            command devenv $argv
          end
        end
      '';

      custom.persist.user.directories = [ ".local/share/direnv" ];
    };
}
