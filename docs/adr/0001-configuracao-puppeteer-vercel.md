# ADR 0001: Configuração do Puppeteer para Implantação no Vercel

## Status
Aprovado

## Data
2026-07-10

## Contexto
O projeto necessita realizar automação de consultas de processos judiciais utilizando o Puppeteer. No entanto, a implantação de navegadores headless em ambientes serverless (especificamente na Vercel) impõe restrições severas:

1. **Limite de Tamanho do Bundle**: As Serverless Functions da Vercel possuem um limite rígido de tamanho (50MB compactado, 250MB descompactado). O pacote padrão `puppeteer` baixa automaticamente um binário do Chromium de aproximadamente ~300MB, ultrapassando os limites e impedindo o deploy.
2. **Sistema de Arquivos Somente Leitura**: O ambiente serverless da Vercel é read-only no momento da execução, impossibilitando baixar ou compilar dinamicamente o navegador em locais arbitrários.
3. **Limites de Tempo de Execução (Timeout)**: Inicializações frias (cold starts) do Chromium somadas à lentidão inerente do scraping de tribunais podem facilmente ultrapassar os 10 segundos padrões do plano Hobby da Vercel.
4. **Relocalização de Binários do Bundler**: O Next.js utiliza o Webpack/Turbopack para otimizar e empacotar rotas da API. Embora o pacote `@sparticuz/chromium` contenha os binários necessários compatíveis com serverless, o processo de compilação (tracing) do Next.js não inclui automaticamente a pasta `node_modules/@sparticuz/chromium/bin`, resultando em um erro em runtime indicando que a pasta do binário não existe.

## Decisão
Para contornar as restrições acima e garantir o funcionamento do Puppeteer em produção, decidimos adotar a seguinte arquitetura:

1. **Separação de Dependências**:
   - Manter o pacote pesado `puppeteer` (com Chromium embutido) estritamente em `devDependencies` para testes e desenvolvimento local.
   - Adicionar os pacotes leves `puppeteer-core` (sem binário embutido) e `@sparticuz/chromium` (versão otimizada para serverless) como dependências de produção (`dependencies`).
2. **Configuração de Pacotes Externos**:
   - Listar `puppeteer-core` e `@sparticuz/chromium` na diretiva `serverExternalPackages` em `next.config.ts`. Isso informa ao Next.js para não tentar empacotar ou relocalizar esses arquivos em runtime.
3. **Rastreamento de Binários (Output File Tracing)**:
   - Configurar explicitamente o `outputFileTracingIncludes` no `next.config.ts` mapeando a rota `/api/processo/scrape` para a pasta de binários do Chromium:
     ```typescript
     outputFileTracingIncludes: {
       "/api/processo/scrape": ["node_modules/@sparticuz/chromium/bin/**/*"],
     }
     ```
     Isso força o Vercel Node File Trace (NFT) a carregar a pasta `bin` necessária no zip da Serverless Function.
4. **Instanciação Dinâmica e Condicional**:
   - Modificar a classe `PuppeteerProcessoScraperProvider` para importar dinamicamente os pacotes em runtime por meio de `await import(...)`:
     - Em **produção** (`process.env.NODE_ENV === 'production'`), inicializa o Chromium do `@sparticuz/chromium` e o executa com o `puppeteer-core`.
     - Em **desenvolvimento/local**, utiliza o `puppeteer` local padrão.
5. **Ajuste de Timeout**:
   - Configurar a propriedade `maxDuration = 60` no arquivo `src/app/api/processo/scrape/route.ts` para conceder até 60 segundos de tempo limite para a rota da API (requer assinatura Pro da Vercel).

## Consequências

### Positivas
* O deploy da aplicação na Vercel conclui sem erros de limite de tamanho de pacote.
* O scraping de processos judiciais funciona de forma transparente em produção, replicando o comportamento de testes locais.
* Não há necessidade de scripts complexos pós-instalação para mover binários de navegadores.

### Negativas
* **Tempo de Resposta**: As primeiras requisições (cold starts) da API de scraping podem ser mais lentas (de 5 a 15 segundos) devido à necessidade de descompactar e inicializar o Chromium.
* **Custo**: Exige conta Vercel Pro para estender a duração de execução da Serverless Function além de 10 segundos.

### Riscos
* **Quebra de Compatibilidade**: Caso a versão do `puppeteer-core` seja atualizada sem alinhar a versão do `@sparticuz/chromium`, podem ocorrer falhas de protocolo de controle. As versões devem ser rigidamente mantidas equivalentes (ex. `puppeteer-core@25.1.0` emparelhado com `@sparticuz/chromium@149.0.0` que provê suporte ao Chromium 149).
