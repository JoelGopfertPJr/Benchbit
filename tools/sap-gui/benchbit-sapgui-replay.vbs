' BenchBit · Reexecução SAP GUI a partir do JSON gravado
' Uso: cscript //nologo benchbit-sapgui-replay.vbs benchbit-sapgui.json [pasta-capturas]
' Para cada passo guarda uma captura (HardCopy) antes e depois, para anexar como evidência no BenchBit.
Option Explicit

Dim fso, txt, app, session, shots, re, m, i, kind, sel, value
Set fso = CreateObject("Scripting.FileSystemObject")
txt = fso.OpenTextFile(WScript.Arguments(0), 1, False, -1).ReadAll
shots = "capturas"
If WScript.Arguments.Count > 1 Then shots = WScript.Arguments(1)
If Not fso.FolderExists(shots) Then fso.CreateFolder shots

Set session = GetObject("SAPGUI").GetScriptingEngine.Children(0).Children(0)

Set re = New RegExp
re.Global = True
re.Pattern = "\{""kind"":""(\w+)"",""selector"":""((?:[^""\\]|\\.)*)"",""value"":""((?:[^""\\]|\\.)*)"""
Set m = re.Execute(txt)

On Error Resume Next
For i = 0 To m.Count - 1
  kind = m(i).SubMatches(0)
  sel = Unesc(m(i).SubMatches(1))
  value = Unesc(m(i).SubMatches(2))
  session.findById("wnd[0]").HardCopy fso.GetAbsolutePathName(shots) & "\step" & (i + 1) & "-antes.png", 2
  Err.Clear
  Select Case kind
    Case "goto":  session.findById("wnd[0]/tbar[0]/okcd").Text = value : session.findById("wnd[0]").sendVKey 0
    Case "fill":  session.findById(sel).Text = value
    Case "check": session.findById(sel).Selected = (LCase(value) = "true" Or value = "-1")
    Case "click": session.findById(sel).Press
    Case "press": session.findById(sel).sendVKey CInt(value)
  End Select
  If Err.Number <> 0 Then
    WScript.Echo "Passo " & (i + 1) & " FALHOU: " & sel & " (" & Err.Description & ")"
  Else
    WScript.Echo "Passo " & (i + 1) & " OK"
  End If
  session.findById("wnd[0]").HardCopy fso.GetAbsolutePathName(shots) & "\step" & (i + 1) & "-depois.png", 2
Next

Function Unesc(s)
  Unesc = Replace(Replace(s, "\""", """"), "\\", "\")
End Function
