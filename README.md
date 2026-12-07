# Planta 3D 🏠

Aplicativo para **desenhar a planta da casa com medidas reais** e ver o resultado em **3D**, feito para usar com o dedo no tablet **Amazon Fire HD 10** (funciona também em celular Android, iPad e computador).

👉 **Abrir o app:** https://orleiluis.github.io/planta-3d/

👉 **Baixar o APK (opcional):** https://github.com/orleiluis/planta-3d/releases/latest

---

## O que ele faz

- **Paredes com medidas em metros**: as cotas (medidas) aparecem automaticamente em cada parede, do lado de fora da casa.
- **Grade com escala** (10 cm por padrão) e régua de escala no canto da tela. O ímã encaixa nos cantos, nas outras paredes e em ângulos de 45°/90°.
- **Cômodos**: arraste de um canto ao outro e ele cria as 4 paredes, com nome e **área em m²**.
- **Portas e janelas**: toque numa parede para colocar. Dá para mudar largura, altura, peitoril, lado de abertura e dobradiça.
- **Medidas exatas**: selecione qualquer item e digite o comprimento, ângulo, espessura ou altura (aceita vírgula: `3,45`).
- **Trena** para medir qualquer distância.
- **Vista 3D**: paredes levantadas com portas e janelas. Modos *Perspectiva*, *De cima* e *Altura dos olhos* (como se você estivesse dentro da sala).
- **2D + 3D lado a lado**: o 3D atualiza enquanto você desenha.
- **Desfazer / Refazer**.
- **Salva sozinho** no próprio tablet. Também dá para **salvar/abrir arquivo .json** e **exportar a planta como imagem PNG** (e o 3D também).
- Funciona **sem internet** depois da primeira vez que abrir.

## Como usar no Fire HD 10

### Opção 1 – Pelo navegador Silk (recomendado, mais simples)

1. Abra o **Silk** no tablet e entre em **https://orleiluis.github.io/planta-3d/**
2. Para ter um ícone na tela inicial: toque no menu **⋮** do Silk → **Adicionar à tela inicial** (em algumas versões aparece como *“Instalar app”* ou *“Adicionar à página inicial”*).
3. Pronto: o ícone **Planta 3D** abre o app em tela cheia. Seus desenhos ficam guardados no tablet.

> Dica: use o tablet **deitado (paisagem)** para ter a barra de ferramentas, o desenho e o painel de medidas lado a lado.

### Opção 2 – Instalar o APK

O Fire OS não tem Google Play, mas aceita instalar APK:

1. No tablet, vá em **Configurações → Segurança e privacidade → Apps de fontes desconhecidas** e permita o **Silk** (ou o app *Arquivos*).
2. Pelo Silk, abra **https://github.com/orleiluis/planta-3d/releases/latest** e toque em **planta-3d.apk**.
3. Abra o arquivo baixado (notificação ou app *Arquivos → Downloads*) e toque em **Instalar**.

O APK é gerado automaticamente pelo GitHub a cada atualização do código.

## Como desenhar (resumo)

| Ferramenta | Como usar |
|---|---|
| ↖ **Selecionar** | Toque num item para editar as medidas no painel da direita. Arraste as **bolinhas azuis** para mover a ponta da parede, ou arraste a parede inteira. Um dedo no vazio move a tela. |
| ▬ **Parede** | Toque no ponto inicial e depois em cada canto. Para terminar, toque de novo no último ponto, feche o contorno ou toque em **Concluir**. Também dá para arrastar o dedo e soltar. |
| ▭ **Cômodo** | Arraste de um canto ao outro. Cria as paredes e o piso com área. |
| 🚪 **Porta** / ⊞ **Janela** | Toque sobre uma parede. Depois ajuste no painel. |
| 📏 **Trena** | Arraste para medir. |
| ⌫ **Apagar** | Toque no que quer apagar. |

- **Zoom**: pinça com dois dedos (ou botões + / −). **Mover a tela**: dois dedos.
- **Enquadrar** mostra a planta inteira.
- **Menu ☰**: novo projeto, exemplo de casa pronta, salvar/abrir arquivo, exportar imagem, tamanho da grade, espessura e pé-direito padrão.
- **No 3D**: 1 dedo gira, 2 dedos dão zoom e movem.

## Para desenvolvedores

```bash
npm install
npm run dev      # servidor local (acessível na rede: abra o IP no tablet)
npm run build    # gera a pasta dist/
```

Feito com [Vite](https://vite.dev) + [Three.js](https://threejs.org), sem outras dependências em tempo de execução. O APK é gerado com [Capacitor](https://capacitorjs.com) pela GitHub Action `apk.yml`; o site é publicado pela Action `pages.yml`.

Estrutura:

- `src/editor2d.js` – desenho 2D, toque, ímã e cotas
- `src/view3d.js` – modelo 3D (paredes, portas, janelas, pisos)
- `src/store.js` – dados do projeto, desfazer/refazer e salvamento automático
- `src/main.js` – interface, painel de propriedades e menu
