' BenchBit · Gravador SAP GUI (SAP GUI Scripting)
' Uso: cscript //nologo benchbit-sapgui-recorder.vbs saida.json
' Pré-requisitos: scripting ativo no servidor (RZ11: sapgui/user_scripting = TRUE)
'                 e no cliente (Opções do SAP GUI > Acessibilidade e scripting > Scripting).
' Abra a transação no SAP GUI antes de correr o script. Para terminar, feche a janela de mensagem.
Option Explicit

Dim outFile, fso, out, app, conn, session, n
outFile = "benchbit-sapgui.json"
If WScript.Arguments.Count > 0 Then outFile = WScript.Arguments(0)

Set app = GetObject("SAPGUI").GetScriptingEngine
Set conn = app.Children(0)
Set session = conn.Children(0)

Set fso = CreateObject("Scripting.FileSystemObject")
Set out = fso.CreateTextFile(outFile, True, True)
out.WriteLine "{""source"":""sap_gui"",""system"":""" & Esc(session.Info.SystemName) & """,""client"":""" & Esc(session.Info.Client) & """,""steps"":["
n = 0

' Regista o estado inicial (transação atual)
Emit "goto", "wnd[0]/tbar[0]/okcd", "/n" & session.Info.Transaction, "Transação " & session.Info.Transaction

WScript.ConnectObject session, "on_"
session.Record = True
MsgBox "BenchBit: a gravar no SAP GUI." & vbCrLf & "Execute o teste e clique OK para terminar.", vbInformation, "BenchBit Recorder"
session.Record = False
WScript.DisconnectObject session

out.WriteLine "]}"
out.Close
WScript.Echo "Gravados " & n & " passos em " & outFile

' Evento disparado pelo SAP GUI por cada alteração gravada
Sub on_Change(ses, comp, cmds)
  Dim i, c, kind, value
  For i = 0 To UBound(cmds)
    c = cmds(i)
    ' c(0)=tipo (M=método, SP=propriedade), c(1)=nome, c(2)=valor
    kind = "call"
    value = ""
    If UBound(c) >= 2 Then value = CStr(c(2))
    If c(0) = "SP" And (c(1) = "text" Or c(1) = "key") Then kind = "fill"
    If c(0) = "SP" And c(1) = "selected" Then kind = "check"
    If c(0) = "M" And c(1) = "press" Then kind = "click"
    If c(0) = "M" And c(1) = "sendVKey" Then kind = "press"
    Emit kind, comp.Id, value, comp.Type & " " & c(1)
  Next
End Sub

Sub Emit(kind, sel, value, label)
  If n > 0 Then out.WriteLine ","
  out.Write "{""kind"":""" & kind & """,""selector"":""" & Esc(sel) & """,""value"":""" & Esc(value) & """,""label"":""" & Esc(label) & """}"
  n = n + 1
End Sub

Function Esc(s)
  s = Replace(CStr(s), "\", "\\")
  s = Replace(s, """", "\""")
  Esc = Replace(Replace(s, vbCr, " "), vbLf, " ")
End Function
