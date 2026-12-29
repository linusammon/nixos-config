let
  prettier = parser: {
    external = {
      command = "prettier-project";
      arguments = [
        "--parser"
        parser
      ];
    };
  };

  tailwind = "tailwindcss-language-server";
  emmet = "emmet-language-server";
in
{
  auto_install_extensions = {
    nix = true;
    toml = true;
    marksman = true;
    emmet = true;
    csharp = true;

    python-snippets = true;
    typescript-snippets = true;
    javascript-snippets = true;
    react-typescript-snippets = true;
    rust-snippets = true;
    csharp-snippets = true;
    html-snippets = true;
    markdown-snippets = true;
  };

  languages = {
    Nix = {
      formatter.external.command = "nixfmt";
      language_servers = [
        "nil"
        "nixd"
      ];
    };

    Python = {
      formatter.external = {
        command = "ruff";
        arguments = [
          "format"
          "--stdin-filename"
          "{buffer_path}"
          "-"
        ];
      };
      language_servers = [
        "pyright"
        "ruff"
      ];
    };

    TypeScript = {
      formatter = prettier "typescript";
      language_servers = [
        "typescript-language-server"
        tailwind
      ];
    };

    TSX = {
      formatter = prettier "typescript";
      language_servers = [
        "typescript-language-server"
        tailwind
        emmet
      ];
    };

    JavaScript = {
      formatter = prettier "babel";
      language_servers = [
        "typescript-language-server"
        tailwind
        emmet
      ];
    };

    CSS = {
      formatter = prettier "css";
      language_servers = [
        "vscode-css-language-server"
        tailwind
        emmet
      ];
    };

    SCSS = {
      formatter = prettier "scss";
      language_servers = [
        "vscode-css-language-server"
        tailwind
        emmet
      ];
    };

    HTML = {
      formatter = prettier "html";
      language_servers = [
        "vscode-html-language-server"
        tailwind
        emmet
      ];
    };

    Markdown = {
      formatter = prettier "markdown";
      language_servers = [ "marksman" ];
    };

    CSharp = {
      formatter.external = {
        command = "csharpier";
        arguments = [
          "format"
          "--write-stdout"
        ];
      };
      language_servers = [ "roslyn" ];
    };
  };

  lsp = {
    pyright = {
      binary = {
        path = "pyright-langserver";
        arguments = [ "--stdio" ];
      };
      settings.python.analysis = {
        typeCheckingMode = "standard";
        autoSearchPaths = true;
        useLibraryCodeForTypes = true;
        autoImportCompletions = true;
        completeFunctionParens = true;
        indexing = true;
        diagnosticMode = "openFilesOnly";
        inlayHints = {
          callArgumentNames = true;
          functionReturnTypes = true;
          variableTypes = true;
          pytestParameters = true;
        };
      };
    };

    ruff.binary = {
      path = "ruff";
      arguments = [ "server" ];
    };

    typescript-language-server = {
      binary = {
        path = "typescript-language-server";
        arguments = [ "--stdio" ];
      };
      initialization_options.preferences = {
        includeInlayParameterNameHints = "all";
        includeInlayFunctionParameterTypeHints = true;
        includeInlayVariableTypeHints = true;
        includeInlayPropertyDeclarationTypeHints = true;
        includeInlayFunctionLikeReturnTypeHints = true;
        includeInlayEnumMemberValueHints = true;
      };
    };

    tailwindcss-language-server.binary = {
      path = "tailwindcss-language-server";
      arguments = [ "--stdio" ];
    };

    package-version-server.binary.path = "package-version-server";

    emmet-language-server.binary = {
      path = "emmet-language-server";
      arguments = [ "--stdio" ];
    };

    vscode-css-language-server.settings = {
      css.lint.unknownAtRules = "ignore";
      scss.lint.unknownAtRules = "ignore";
    };

    rust-analyzer.initialization_options = {
      check.command = "clippy";
      cargo.features = "all";
      procMacro.enable = true;
      lens.enable = false;
    };

    roslyn = {
      binary = {
        path = "Microsoft.CodeAnalysis.LanguageServer";
        arguments = [
          "--stdio"
          "--autoLoadProjects"
        ];
      };
      settings."projects.dotnet_enable_file_based_programs" = false;
    };
  };

  dap.netcoredbg.binary = "netcoredbg";
}
