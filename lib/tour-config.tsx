import React from 'react';
import type { TourStep } from '@/components/ui/tour';

export const HOMEPAGE_TOUR_ID = 'homepage-intake-tour';

export const homepageTourSteps: TourStep[] = [
  {
    selectorId: 'intake-card-container',
    position: 'top',
    padding: 24,
    borderRadius: 0,
    content: (
      <div className="space-y-2">
        <h3 className="font-display font-bold text-sm uppercase tracking-wider text-foreground">
          /// COMO FUNCIONA O PROTOCOLO ///
        </h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Nesta tela você configura a música que deseja analisar. O formulário busca a faixa,
          recupera a letra original e gera uma análise detalhada sobre o significado e a linguagem
          da canção.
        </p>
      </div>
    ),
  },
  {
    selectorId: 'artist-id-row',
    position: 'bottom',
    borderRadius: 0,
    padding: 0,
    content: (
      <div className="space-y-2">
        <h3 className="font-display font-bold text-sm uppercase tracking-wider text-foreground">
          [ 01 // BUSCA DE ARTISTA ]
        </h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Digite o nome do artista ou banda. Dica: se não encontrar de primeira, tente usar a grafia
          original do nome em inglês ou sem acentos.
        </p>
      </div>
    ),
  },
  {
    selectorId: 'track-title-row',
    position: 'bottom',
    borderRadius: 0,
    padding: 0,
    content: (
      <div className="space-y-2">
        <h3 className="font-display font-bold text-sm uppercase tracking-wider text-foreground">
          [ 02 // SELEÇÃO DA FAIXA ]
        </h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Digite o título da música. <em>Nota:</em> Músicas muito recentes ou lançamentos
          independentes de menor visibilidade podem levar alguns dias para aparecer no catálogo.
        </p>
      </div>
    ),
  },
  {
    selectorId: 'target-lang-row',
    position: 'bottom',
    borderRadius: 0,
    padding: 0,
    content: (
      <div className="space-y-2">
        <h3 className="font-display font-bold text-sm uppercase tracking-wider text-foreground">
          [ 03 // IDIOMA DE DESTINO ]
        </h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Escolha o idioma em que deseja receber a tradução e as explicações do relatório final.
        </p>
      </div>
    ),
  },
  {
    selectorId: 'artifact-data-container',
    position: 'top',
    borderRadius: 0,
    padding: 0,
    content: (
      <div className="space-y-2">
        <h3 className="font-display font-bold text-sm uppercase tracking-wider text-foreground">
          [ 04 // SELEÇÃO DE VERSOS ]
        </h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Com a música selecionada, use o botão <strong>[ FETCH_EVIDENCE ]</strong> para escolher
          exatamente os blocos ou trechos que você quer ver explicados no relatório.
        </p>
      </div>
    ),
  },
  {
    selectorId: 'execute-protocol-btn',
    position: 'top',
    borderRadius: 0,
    padding: 0,
    content: (
      <div className="space-y-2">
        <h3 className="font-display font-bold text-sm uppercase tracking-wider text-foreground">
          [ 05 // GERAR RELATÓRIO ]
        </h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Para processar análises e salvar seus relatórios no arquivo, basta estar conectado à sua
          conta. Clique em <strong>Concluir</strong> para finalizar o tour.
        </p>
      </div>
    ),
  },
];
