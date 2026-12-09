# BenchBit · Scripts SAP GUI (preparação)

Fora do âmbito do MVP, mas prontos para o primeiro teste num ambiente SAP GUI.

- `benchbit-sapgui-recorder.vbs`: grava as ações do SAP GUI (via SAP GUI Scripting) num ficheiro JSON com o mesmo formato de passos que a extensão web (`kind`, `selector`, `value`, `label`). O `selector` é o ID do SAP GUI (ex.: `wnd[0]/usr/ctxtVBAK-AUART`).
- `benchbit-sapgui-replay.vbs`: reexecuta o JSON e guarda capturas antes/depois de cada passo.

Pré-requisitos:
1. No servidor: transação RZ11, parâmetro `sapgui/user_scripting = TRUE`.
2. No cliente: Opções do SAP GUI > Acessibilidade e scripting > Scripting > ativar (e desligar os avisos, se a política permitir).
3. Windows com `cscript`.

Próximo passo (com a sandbox SAP): importar o JSON no editor de testes como steps editáveis e anexar as capturas à execução.
