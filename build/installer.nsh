; Uninstall page that chooses what to delete. Included through package.json nsis.include.
; Rules: everything is kept unless ticked; only the folders and files named below are deleted, never a chosen root;
; no page and no deletion for silent runs (/S) or an update (--updated). Strings: build/installer-strings.nsh (generated).
; Only top-level links are checked: a link inside a folder that is deleted is not detected.

!include "installer-strings.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifdef BUILD_UNINSTALLER
Var UnDefaultDir
Var UnMovedData
Var UnDraftCount
Var UnHwndIrrev
Var UnHwndRegen
Var UnHwndModels
Var UnHwndInternal
Var UnChkIrrev
Var UnChkRegen
Var UnChkModels
Var UnChkInternal
Var UnLinkList
!endif

!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
  UninstPage custom un.KeepPage un.KeepLeave
!macroend

; Classes. Each macro takes an action macro name and a relative path under the layer 2 root.
!macro un_GroupIrrev Action
  ; Local State holds the key of secrets and drafts, so it is removed only with them
  !insertmacro ${Action} "config"
  !insertmacro ${Action} "secrets"
  !insertmacro ${Action} "drafts"
  !insertmacro ${Action} "user-notes.json"
  !insertmacro ${Action} "fonts"
  !insertmacro ${Action} "logs"
  !insertmacro ${Action} "sessions"
  !insertmacro ${Action} "Local State"
!macroend

!macro un_GroupRegen Action
  !insertmacro ${Action} "Cache"
  !insertmacro ${Action} "Code Cache"
  !insertmacro ${Action} "GPUCache"
  !insertmacro ${Action} "tmp"
!macroend

!macro un_GroupModels Action
  !insertmacro ${Action} "Vector\EmbeddingModels"
!macroend

!macro un_GroupInternal Action
  !insertmacro ${Action} "Network"
  !insertmacro ${Action} "Session Storage"
  !insertmacro ${Action} "WebStorage"
  !insertmacro ${Action} "Preferences"
  !insertmacro ${Action} "blob_storage"
  !insertmacro ${Action} "Shared Dictionary"
  !insertmacro ${Action} "DIPS"
  !insertmacro ${Action} "Extension State"
  !insertmacro ${Action} "lockfile"
  !insertmacro ${Action} "DevToolsActivePort"
  !insertmacro ${Action} "declarative_performance_observer.db"
!macroend

; Action: removes one item from the default folder and from the moved layer 2 root
!macro un_RemoveIn Rel
  RMDir /r "$UnDefaultDir\${Rel}"
  Delete "$UnDefaultDir\${Rel}"
  ${If} $UnMovedData != ""
    RMDir /r "$UnMovedData\${Rel}"
    Delete "$UnMovedData\${Rel}"
  ${EndIf}
!macroend

; Action: notes the item when it is a link in either place
!macro un_CheckLinkIn Rel
  Push "$UnDefaultDir\${Rel}"
  Call un.NoteLink
  ${If} $UnMovedData != ""
    Push "$UnMovedData\${Rel}"
    Call un.NoteLink
  ${EndIf}
!macroend

; The uninstaller functions are compiled only in the uninstaller pass (BUILD_UNINSTALLER), so the installer has no un. code
!ifdef BUILD_UNINSTALLER
Function un.ResolveLayout
  StrCpy $UnDefaultDir "$APPDATA\vect-or-edit"
  StrCpy $UnMovedData ""
  ; The INI is trusted only next to the app's own marker, for a real folder that is neither a drive root nor a link
  ${If} ${FileExists} "$UnDefaultDir\config\data-location.json"
    ReadINIStr $0 "$UnDefaultDir\config\uninstall-location.ini" "Data" "Root"
    StrLen $2 $0
    ${If} $2 > 3
    ${AndIf} ${FileExists} "$0\Data\*.*"
      StrCpy $3 "$0\Data"
      System::Call 'kernel32::GetFileAttributesW(t r3) i .r1'
      IntOp $1 $1 & 0x400
      ${If} $1 = 0
        StrCpy $UnMovedData $3
      ${EndIf}
    ${EndIf}
  ${EndIf}
FunctionEnd

; Stack: path. Returns nothing; adds the path to UnLinkList when it has the reparse-point attribute (junction or symlink)
Function un.NoteLink
  Exch $0
  Push $1
  System::Call 'kernel32::GetFileAttributesW(t r0) i .r1'
  ${If} $1 <> -1
    IntOp $1 $1 & 0x400
    ${If} $1 <> 0
      StrCpy $UnLinkList "$UnLinkList$0$\r$\n"
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
FunctionEnd

; Stack: folder. Adds the number of *.json files (drafts) in <folder>\drafts to UnDraftCount
Function un.CountDrafts
  Exch $0
  Push $1
  Push $2
  FindFirst $1 $2 "$0\drafts\*.json"
  ${If} $1 != ""
    ${Do}
      IntOp $UnDraftCount $UnDraftCount + 1
      FindNext $1 $2
      ${If} $2 == ""
        ${Break}
      ${EndIf}
    ${Loop}
    FindClose $1
  ${EndIf}
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

Function un.KeepPage
  ${If} ${Silent}
    Abort
  ${EndIf}
  Call un.ResolveLayout
  StrCpy $UnDraftCount 0
  Push $UnDefaultDir
  Call un.CountDrafts
  ${If} $UnMovedData != ""
    Push $UnMovedData
    Call un.CountDrafts
  ${EndIf}

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 12u "$(VO_UN_KEEP_TITLE)"
  Pop $0
  ${NSD_CreateLabel} 0 14u 100% 12u "$(VO_UN_KEEP_SUB)"
  Pop $0
  ${NSD_CreateLabel} 0 26u 100% 12u "$(VO_UN_KEEP_INTRO)"
  Pop $0
  ${NSD_CreateCheckbox} 0 44u 100% 12u "$(VO_UN_IRREV)"
  Pop $UnHwndIrrev
  ${NSD_CreateLabel} 12u 58u 100% 12u "$(VO_UN_DRAFTS_PRE)$UnDraftCount$(VO_UN_DRAFTS_POST)"
  Pop $0
  ${NSD_CreateCheckbox} 0 76u 100% 12u "$(VO_UN_REGEN)"
  Pop $UnHwndRegen
  ${NSD_CreateCheckbox} 0 92u 100% 12u "$(VO_UN_MODELS)"
  Pop $UnHwndModels
  ${NSD_CreateCheckbox} 0 108u 100% 12u "$(VO_UN_INTERNAL)"
  Pop $UnHwndInternal
  nsDialogs::Show
FunctionEnd

Function un.KeepLeave
  ${NSD_GetState} $UnHwndIrrev $UnChkIrrev
  ${NSD_GetState} $UnHwndRegen $UnChkRegen
  ${NSD_GetState} $UnHwndModels $UnChkModels
  ${NSD_GetState} $UnHwndInternal $UnChkInternal
  StrCpy $UnLinkList ""
  ${If} $UnChkIrrev == ${BST_CHECKED}
    !insertmacro un_GroupIrrev un_CheckLinkIn
  ${EndIf}
  ${If} $UnChkRegen == ${BST_CHECKED}
    !insertmacro un_GroupRegen un_CheckLinkIn
  ${EndIf}
  ${If} $UnChkModels == ${BST_CHECKED}
    !insertmacro un_GroupModels un_CheckLinkIn
  ${EndIf}
  ${If} $UnChkInternal == ${BST_CHECKED}
    !insertmacro un_GroupInternal un_CheckLinkIn
  ${EndIf}
  ${If} $UnLinkList != ""
    MessageBox MB_OK|MB_ICONSTOP "$(VO_UN_LINK_FOUND)$\r$\n$UnLinkList"
    Abort
  ${EndIf}
FunctionEnd

Function un.DeleteSelected
  ${If} $UnChkIrrev == ${BST_CHECKED}
    !insertmacro un_GroupIrrev un_RemoveIn
  ${EndIf}
  ${If} $UnChkRegen == ${BST_CHECKED}
    !insertmacro un_GroupRegen un_RemoveIn
  ${EndIf}
  ${If} $UnChkModels == ${BST_CHECKED}
    !insertmacro un_GroupModels un_RemoveIn
  ${EndIf}
  ${If} $UnChkInternal == ${BST_CHECKED}
    !insertmacro un_GroupInternal un_RemoveIn
  ${EndIf}
FunctionEnd

!endif

!macro customUnInstall
  Call un.ResolveLayout
  ${IfNot} ${isUpdated}
  ${AndIfNot} ${Silent}
    Call un.DeleteSelected
  ${EndIf}
!macroend
