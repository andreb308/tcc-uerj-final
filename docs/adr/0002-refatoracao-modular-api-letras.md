# ADR 0002: Modularização e Consolidação da API de Busca de Letras

## Status
Aprovado

## Data
2026-07-12

## Contexto
Originalmente, a busca e raspagem de letras de música estavam acopladas à rota dinâmica `/api/songs/[id]/lyrics` (fortemente vinculada a registros pré-existentes de músicas no banco de dados). Além disso, a lógica de busca/raspagem de múltiplos provedores e as funções utilitárias auxiliares de texto estavam concentradas em arquivos únicos monolíticos (`route.ts` e `lyricSearch.ts`).

Esse acoplamento gerava os seguintes problemas:
1. **Dificuldade de Manutenção**: Testar ou atualizar as regras de extração de um provedor específico (ex: Genius ou AZLyrics) exigia alterar arquivos grandes, aumentando o risco de quebrar outros scrapers.
2. **Dependência de ID**: Não era possível pesquisar letras para músicas recém-buscadas ou digitadas pelo usuário que ainda não estivessem persistidas com um ID de banco de dados.
3. **Duplicação de Código**: Lógicas de tratamento de strings, remoção de tags e tratamento de erros de rede eram duplicadas ou inconsistentes entre os fluxos de busca.

## Decisão
Decidimos refatorar completamente a arquitetura da API de busca de letras, migrando para um design desacoplado, modular e baseado em responsabilidade única:

1. **Desacoplamento de Rota**:
   - Migramos o endpoint de `/api/songs/[id]/lyrics` para `/api/songs/lyrics`, recebendo o nome do artista (`artist`) e o título da música (`title`) via query parameters, permitindo buscas de letras independentes do banco de dados.

2. **Isolamento de Provedores (Sources)**:
   - Dividimos a lógica de busca em arquivos independentes localizados em `app/api/songs/lyrics/sources/` (ex: `genius.ts`, `azlyrics.ts`, `parolesnet.ts`, `letras.ts`, etc.). Cada arquivo exporta uma função focada puramente na estratégia de consulta e extração do seu respectivo provedor.

3. **Consolidação de Helpers**:
   - Agrupamos todas as funções utilitárias reutilizáveis em `app/api/songs/lyrics/helpers.ts`, abrangendo lógicas de distância de Levenshtein, correspondência de títulos (`titleMatches`), limpeza de tags e blocos de publicidade (`textln`, `cleanLyrics`), e gerenciamento de sinais de aborto/timeouts de rede (`fetchHtml`).

4. **Orquestrador Central**:
   - O arquivo principal `app/api/songs/lyrics/route.ts` passou a atuar estritamente como um orquestrador leve. Ele gerencia o cache, coordena a execução paralela (`Promise.any`) dos provedores habilitados, e aplica fallbacks alternativos (como buscas com títulos higienizados ou apenas com o artista principal).

## Consequências

### Positivas
* **Manutenibilidade e Testabilidade**: Mudanças de seletores HTML ou correções de CAPTCHA em um provedor afetam apenas o arquivo correspondente na pasta `sources/`.
* **Escalabilidade**: Adicionar um novo provedor de letras agora consiste apenas em criar um novo arquivo em `sources/` e registrá-lo no array de orquestração em `route.ts`.
* **Reutilização de Código**: Garantia de formatação e limpeza homogênea das letras vindas de qualquer provedor devido aos helpers centralizados.
* **Flexibilidade**: Possibilidade de buscar e exibir letras no frontend antes mesmo do cadastro definitivo da música no banco de dados.

### Negativas / Riscos
* **Atualização do Frontend**: Exigiu refatorar as chamadas Ajax do componente de modal de letras no frontend para a nova rota genérica.
* **Complexidade no Orquestrador**: A orquestração paralela com múltiplos fallbacks exige controle preciso de timeouts para evitar requisições pendentes desnecessárias.
