let
  paneNav = {
    "ctrl-h" = "workspace::ActivatePaneLeft";
    "ctrl-j" = "workspace::ActivatePaneDown";
    "ctrl-k" = "workspace::ActivatePaneUp";
    "ctrl-l" = "workspace::ActivatePaneRight";
  };

  resize = {
    "alt-h" = "vim::ResizePaneLeft";
    "alt-l" = "vim::ResizePaneRight";
    "alt-j" = "vim::ResizePaneDown";
    "alt-k" = "vim::ResizePaneUp";
  };

  rightDockResize = {
    "alt-h" = [
      "workspace::IncreaseActiveDockSize"
      { px = 0; }
    ];
    "alt-l" = [
      "workspace::DecreaseActiveDockSize"
      { px = 0; }
    ];
  };

  leader = {
    "space b" = "tab_switcher::Toggle";
    "space e" = "project_panel::ToggleFocus";
    "space t" = "workspace::NewCenterTerminal";
    "space g" = "git_panel::ToggleFocus";
    "space d" = "diagnostics::Deploy";
    "space p" = "projects::OpenRecent";
    "space i" = "agent::ToggleFocus";
    "space I" = "multi_workspace::ToggleWorkspaceSidebar";
    "space n" = "agent::NewThread";
    "space x" = "pane::CloseActiveItem";

    "space w v" = "pane::SplitVertical";
    "space w s" = "pane::SplitHorizontal";
    "space w t" = [
      "action::Sequence"
      [
        [
          "pane::SplitHorizontal"
          { mode = "EmptyPane"; }
        ]
        "workspace::NewCenterTerminal"
      ]
    ];
    "space w T" = [
      "action::Sequence"
      [
        [
          "pane::SplitVertical"
          { mode = "EmptyPane"; }
        ]
        "workspace::NewCenterTerminal"
      ]
    ];
    "space w n" = "workspace::NewFileSplitHorizontal";
    "space w w" = "workspace::ActivateNextPane";
    "space w H" = "workspace::MovePaneLeft";
    "space w J" = "workspace::MovePaneDown";
    "space w K" = "workspace::MovePaneUp";
    "space w L" = "workspace::MovePaneRight";
    "space w x" = "workspace::SwapPaneAdjacent";
    "space w z" = "workspace::ToggleZoom";
    "space w o" = "workspace::CloseInactiveTabsAndPanes";
  };
in
[
  {
    context = "Workspace";
    bindings = paneNav // resize;
  }
  {
    context = "AcpThread || (AcpThread > Editor)";
    bindings = {
      "alt-y" = "agent::AllowOnce";
      "alt-s" = "agent::AllowAlways";
      "alt-n" = "agent::RejectOnce";
    };
  }
  {
    context = "!Editor && !Terminal";
    bindings = leader;
  }
  {
    context = "Editor && VimControl && !VimWaiting && !menu";
    bindings =
      paneNav
      // resize
      // leader
      // {
        "space W" = "workspace::Save";
        "-" = [
          "workspace::SendKeystrokes"
          "]"
        ];
        "_" = [
          "workspace::SendKeystrokes"
          "["
        ];
      };
  }
  {
    context = "CommitEditor > Editor";
    bindings = paneNav;
  }
  {
    context = "(Picker || menu) && !Editor";
    bindings = {
      "j" = "menu::SelectNext";
      "k" = "menu::SelectPrevious";
      "g g" = "menu::SelectFirst";
      "g e" = "menu::SelectLast";
    };
  }
  {
    context = "menu && !Editor";
    bindings = {
      "h" = "menu::SelectParent";
      "l" = "menu::SelectChild";
    };
  }
  {
    context = "Picker > Editor";
    bindings = {
      "tab" = "menu::SelectNext";
      "shift-tab" = "menu::SelectPrevious";
    };
  }
  {
    context = "TabSwitcher";
    bindings."d" = "tab_switcher::CloseSelectedItem";
  }
  {
    context = "MarkdownPreview";
    bindings = paneNav // {
      "j" = "markdown::ScrollDown";
      "k" = "markdown::ScrollUp";
      "g e" = "markdown::ScrollToBottom";
    };
  }
  {
    context = "GitGraph && !GitGraphSearchBar";
    bindings."g e" = "menu::SelectLast";
  }
  {
    context = "ProjectPanel && not_editing";
    bindings = paneNav // {
      "j" = "menu::SelectNext";
      "k" = "menu::SelectPrevious";
      "h" = "project_panel::CollapseSelectedEntry";
      "l" = "project_panel::ExpandSelectedEntry";
      "a" = "project_panel::NewFile";
      "A" = "project_panel::NewDirectory";
      "r" = "project_panel::Rename";
      "d" = [
        "project_panel::Trash"
        { skip_prompt = false; }
      ];
      "u" = "project_panel::Undo";
      "U" = "project_panel::Redo";
      "g e" = "menu::SelectLast";
      "y" = "project_panel::Copy";
      "x" = "project_panel::Cut";
      "p" = "project_panel::Paste";
      "/" = "project_panel::NewSearchInDirectory";
      "space x" = "workspace::ToggleLeftDock";
    };
  }
  {
    context = "GitPanel && (ChangesList || HistoryList) && !GitBranchSelector && !GitRepositorySelector";
    bindings = paneNav // {
      "g g" = "menu::SelectFirst";
      "g e" = "menu::SelectLast";
      "shift-h" = "git_panel::ActivateChangesTab";
      "shift-l" = "git_panel::ActivateHistoryTab";
      "space x" = "workspace::ToggleLeftDock";
    };
  }
  {
    context = "GitPanel && ChangesList && !GitBranchSelector && !GitRepositorySelector";
    bindings = {
      "j" = "git_panel::NextEntry";
      "k" = "git_panel::PreviousEntry";
      "h" = "git_panel::CollapseSelectedEntry";
      "l" = "git_panel::ExpandSelectedEntry";
      "enter" = "menu::Confirm";
      "g shift-o" = "git::ToggleStaged";
      "g u" = "git::StageFile";
      "g shift-u" = "git::UnstageFile";
      "g shift-r" = [
        "git::RestoreFile"
        { skip_prompt = false; }
      ];
      "a" = "git::StageAll";
      "A" = "git::UnstageAll";
      "f" = "git::Fetch";
      "p" = "git::Pull";
      "P" = "git::Push";
    };
  }
  {
    context = "ThreadsSidebar && not_searching";
    bindings = paneNav // {
      "j" = "menu::SelectNext";
      "k" = "menu::SelectPrevious";
      "h" = "menu::SelectParent";
      "l" = "menu::SelectChild";
      "enter" = "menu::Confirm";
      "n" = "agents_sidebar::NewThreadInGroup";
      "/" = "agents_sidebar::FocusSidebarFilter";
      "t" = "agents_sidebar::ToggleThreadHistory";
      "g g" = "menu::SelectFirst";
      "g e" = "menu::SelectLast";
      "r" = "agent::RenameSelectedThread";
      "x" = "agent::ArchiveSelectedThread";
      "d" = "agent::RemoveSelectedThread";
      "ctrl-h" = "multi_workspace::FocusWorkspaceSidebar";
      "space x" = "multi_workspace::ToggleWorkspaceSidebar";
    };
  }
  {
    context = "AcpThread || ThreadHistory || ThreadsArchiveView";
    bindings = rightDockResize;
  }
  {
    context = "AcpThread && !Editor";
    bindings = {
      "j" = "agent::ScrollOutputLineDown";
      "k" = "agent::ScrollOutputLineUp";
      "ctrl-d" = "agent::ScrollOutputPageDown";
      "ctrl-u" = "agent::ScrollOutputPageUp";
      "g g" = "agent::ScrollOutputToTop";
      "g e" = "agent::ScrollOutputToBottom";
      "shift-g" = "agent::ScrollOutputToBottom";
    };
  }
  {
    context = "AcpThread > Editor";
    bindings =
      paneNav
      // rightDockResize
      // {
        "ctrl-l" = "multi_workspace::FocusWorkspaceSidebar";
      };
  }
  {
    context = "AcpThread > Editor && vim_mode == helix_normal";
    bindings = {
      "escape" = "editor::Cancel";
      "space x" = "workspace::ToggleRightDock";
      "space m" = "agent::CycleModeSelector";
      "space M" = "agent::ToggleModelSelector";
      "shift-j" = "agent::ScrollOutputLineDown";
      "shift-k" = "agent::ScrollOutputLineUp";
      "shift-g" = "agent::ScrollOutputToBottom";
    };
  }
  {
    context = "AgentPanel";
    bindings = paneNav // {
      "ctrl-o" = "agents_sidebar::ToggleThreadSwitcher";
      "ctrl-l" = "multi_workspace::FocusWorkspaceSidebar";
    };
  }
  {
    context = "(AgentPanel || AcpThread || ThreadHistory || ThreadsArchiveView) && !Editor && !Terminal";
    bindings."space x" = "workspace::ToggleRightDock";
  }
  {
    context = "Terminal";
    bindings = paneNav // {
      "ctrl-shift-j" = "terminal::ScrollLineDown";
      "ctrl-shift-k" = "terminal::ScrollLineUp";
      "ctrl-shift-d" = "terminal::ScrollPageDown";
      "ctrl-shift-u" = "terminal::ScrollPageUp";
      "ctrl-shift-g" = "terminal::ScrollToBottom";
      "ctrl-shift-space" = "terminal::ToggleViMode";
    };
  }
]
