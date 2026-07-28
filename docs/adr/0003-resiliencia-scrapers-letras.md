# ADR 0003: Resiliência e Evasão de Detecção em Scrapers de Letras

## Status
Aprovado

## Data
2026-07-12

## Contexto
Após a modularização dos scrapers de letras de música, alguns provedores integrados (`Paroles.net` e `AZLyrics`) apresentaram instabilidades em runtime decorrentes de:
1. **Mudanças Estruturais no HTML**: O site `Paroles.net` atualizou seu layout, substituindo a classe do wrapper de letras de `.song-text` para `<article class="lyrics">`, quebrando o extrator. No `AZLyrics`, alterações de grid Bootstrap podiam quebrar o seletor baseado em classes de coluna.
2. **Bloqueio por Comportamento de Robô**: O site `AZLyrics` emprega proteção rígida contra scrapers. Requisições frequentes vindas de um mesmo User-Agent padrão eram barradas e redirecionadas para um desafio de CAPTCHA, apresentando o erro *"Our systems have detected unusual activity from your IP address"*.

## Decisão
Decidimos implementar melhorias de resiliência e técnicas simples de evasão de bloqueio nos módulos individuais de extração:

1. **Seletores de Fallback**:
   - No `Paroles.net`, passamos a tentar extrair o container de letras `.lyrics` e, caso ausente, recorremos a `.song-text` como fallback para manter retrocompatibilidade.
   - No `AZLyrics`, adicionamos o seletor genérico `.main-page div` caso o seletor de grid `.col-xs-12.col-lg-8.text-center div` não retorne elementos.

2. **Interceptação e Erros Claros de CAPTCHA**:
   - Adicionamos verificação na resposta HTML do `AZLyrics` para detectar a string *"unusual activity"*. Caso o CAPTCHA seja disparado, lançamos imediatamente o erro descritivo `Blocked by AZLyrics bot detection / CAPTCHA`, evitando processamentos inúteis de páginas quebradas.

3. **Rotação Dinâmica de User-Agent**:
   - Adicionamos um pool de assinaturas de navegadores reais (Chrome, Firefox, Safari sob macOS, Windows e Linux) chamado `USER_AGENTS` no arquivo `helpers.ts`.
   - Implementamos a função utilitária `getRandomUserAgent()` para obter um cabeçalho aleatório a cada chamada de scraper.
   - Atualizamos a chamada de fetch no `AZLyrics` para enviar esse User-Agent variável.

## Consequências

### Positivas
* **Resiliência a Mudanças de Layout**: Páginas com layouts novos ou antigos são lidas com sucesso graças aos seletores alternativos.
* **Transparência de Erros**: O monitoramento da API consegue diferenciar erros de scraping comum de bloqueios de IP causados por robôs.
* **Redução na Taxa de Bloqueio**: A rotação de User-Agent diminui a assinatura de bot repetitiva, permitindo mais buscas sucessivas antes de eventuais bloqueios.

### Negativas / Riscos
* **Dependência de Reputação de IP**: Se o IP da máquina servidora for bloqueado em nível de rede/Cloudflare, a variação de User-Agent se torna ineficaz. Caso isso ocorra em produção, será necessário integrar serviços de proxy rotativo.
