export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      alerts: {
        Row: {
          asset_id: string | null
          created_at: string
          id: string
          is_read: boolean
          kind: string
          message: string | null
          severity: string
          signal_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          kind: string
          message?: string | null
          severity?: string
          signal_id?: string | null
          title: string
        }
        Update: {
          asset_id?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          kind?: string
          message?: string | null
          severity?: string
          signal_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "alerts_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      analysis_runs: {
        Row: {
          approved: number
          combinations_analyzed: number
          details: NonNullable<Json>
          engine_version: string
          error: string | null
          finished_at: string | null
          high_confidence: number
          id: string
          regime_compatible: number
          risk_accepted: number
          started_at: string
          statistical_edge: number
          status: string
          technical_signals: number
          trigger: string
          valid_setups: number
        }
        ComputedFields: never
        Insert: {
          approved?: number
          combinations_analyzed?: number
          details?: NonNullable<Json>
          engine_version: string
          error?: string | null
          finished_at?: string | null
          high_confidence?: number
          id?: string
          regime_compatible?: number
          risk_accepted?: number
          started_at?: string
          statistical_edge?: number
          status?: string
          technical_signals?: number
          trigger?: string
          valid_setups?: number
        }
        Update: {
          approved?: number
          combinations_analyzed?: number
          details?: NonNullable<Json>
          engine_version?: string
          error?: string | null
          finished_at?: string | null
          high_confidence?: number
          id?: string
          regime_compatible?: number
          risk_accepted?: number
          started_at?: string
          statistical_edge?: number
          status?: string
          technical_signals?: number
          trigger?: string
          valid_setups?: number
        }
        Relationships: []
      }
      asset_data_status: {
        Row: {
          asset_id: string
          candles_total: number
          consecutive_failures: number
          created_at: string
          gap_details: NonNullable<Json>
          gaps_detected: number
          id: string
          is_stale: boolean
          last_candle_ts: string | null
          last_error: string | null
          last_ingested_at: string | null
          last_success_at: string | null
          provider: string | null
          quality: string
          staleness_minutes: number | null
          stored_gap_details: Json | null
          stored_gaps_checked_at: string | null
          stored_gaps_count: number | null
          stored_intrasession_gaps: number | null
          stored_max_gap_days: number | null
          stored_multiday_gaps: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          candles_total?: number
          consecutive_failures?: number
          created_at?: string
          gap_details?: NonNullable<Json>
          gaps_detected?: number
          id?: string
          is_stale?: boolean
          last_candle_ts?: string | null
          last_error?: string | null
          last_ingested_at?: string | null
          last_success_at?: string | null
          provider?: string | null
          quality?: string
          staleness_minutes?: number | null
          stored_gap_details?: Json | null
          stored_gaps_checked_at?: string | null
          stored_gaps_count?: number | null
          stored_intrasession_gaps?: number | null
          stored_max_gap_days?: number | null
          stored_multiday_gaps?: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Update: {
          asset_id?: string
          candles_total?: number
          consecutive_failures?: number
          created_at?: string
          gap_details?: NonNullable<Json>
          gaps_detected?: number
          id?: string
          is_stale?: boolean
          last_candle_ts?: string | null
          last_error?: string | null
          last_ingested_at?: string | null
          last_success_at?: string | null
          provider?: string | null
          quality?: string
          staleness_minutes?: number | null
          stored_gap_details?: Json | null
          stored_gaps_checked_at?: string | null
          stored_gaps_count?: number | null
          stored_intrasession_gaps?: number | null
          stored_max_gap_days?: number | null
          stored_multiday_gaps?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_data_status_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_relations: {
        Row: {
          asset_id: string
          created_at: string
          expected_correlation: number | null
          id: string
          notes: string | null
          related_asset_id: string | null
          relation_type: string
          series_id: string | null
          weight: number
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          created_at?: string
          expected_correlation?: number | null
          id?: string
          notes?: string | null
          related_asset_id?: string | null
          relation_type?: string
          series_id?: string | null
          weight?: number
        }
        Update: {
          asset_id?: string
          created_at?: string
          expected_correlation?: number | null
          id?: string
          notes?: string | null
          related_asset_id?: string | null
          relation_type?: string
          series_id?: string | null
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "asset_relations_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_relations_related_asset_id_fkey"
            columns: ["related_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_relations_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "external_series"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          created_at: string
          currency: string
          id: string
          is_active: boolean
          market: string
          name: string | null
          provider_symbol: string | null
          sector: string | null
          symbol: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          id?: string
          is_active?: boolean
          market?: string
          name?: string | null
          provider_symbol?: string | null
          sector?: string | null
          symbol: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          id?: string
          is_active?: boolean
          market?: string
          name?: string | null
          provider_symbol?: string | null
          sector?: string | null
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      backtest_canonical_cells: {
        Row: {
          asset_id: string
          backtest_run_id: string
          chosen_at: string
          engine_version: string
          first_signal_at: string | null
          id: string
          last_signal_at: string | null
          market: string
          n_candidate_runs: number
          n_primary: number
          n_rows: number
          selection_rule: string
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          backtest_run_id: string
          chosen_at?: string
          engine_version: string
          first_signal_at?: string | null
          id?: string
          last_signal_at?: string | null
          market: string
          n_candidate_runs: number
          n_primary: number
          n_rows: number
          selection_rule: string
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Update: {
          asset_id?: string
          backtest_run_id?: string
          chosen_at?: string
          engine_version?: string
          first_signal_at?: string | null
          id?: string
          last_signal_at?: string | null
          market?: string
          n_candidate_runs?: number
          n_primary?: number
          n_rows?: number
          selection_rule?: string
          timeframe?: Database["public"]["Enums"]["timeframe"]
        }
        Relationships: [
          {
            foreignKeyName: "backtest_canonical_cells_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backtest_canonical_cells_backtest_run_id_fkey"
            columns: ["backtest_run_id"]
            isOneToOne: false
            referencedRelation: "backtest_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      backtest_results: {
        Row: {
          avg_loss: number | null
          avg_win: number | null
          backtest_id: string
          bucket_key: string | null
          bucket_type: string
          cumulative_return: number | null
          details: NonNullable<Json>
          expectancy: number | null
          id: number
          max_drawdown: number | null
          max_loss: number | null
          max_loss_streak: number | null
          max_win: number | null
          max_win_streak: number | null
          occurrences: number
          payoff: number | null
          profit_factor: number | null
          sharpe: number | null
          sortino: number | null
          trades: number
          win_rate: number | null
        }
        ComputedFields: never
        Insert: {
          avg_loss?: number | null
          avg_win?: number | null
          backtest_id: string
          bucket_key?: string | null
          bucket_type?: string
          cumulative_return?: number | null
          details?: NonNullable<Json>
          expectancy?: number | null
          id?: number
          max_drawdown?: number | null
          max_loss?: number | null
          max_loss_streak?: number | null
          max_win?: number | null
          max_win_streak?: number | null
          occurrences?: number
          payoff?: number | null
          profit_factor?: number | null
          sharpe?: number | null
          sortino?: number | null
          trades?: number
          win_rate?: number | null
        }
        Update: {
          avg_loss?: number | null
          avg_win?: number | null
          backtest_id?: string
          bucket_key?: string | null
          bucket_type?: string
          cumulative_return?: number | null
          details?: NonNullable<Json>
          expectancy?: number | null
          id?: number
          max_drawdown?: number | null
          max_loss?: number | null
          max_loss_streak?: number | null
          max_win?: number | null
          max_win_streak?: number | null
          occurrences?: number
          payoff?: number | null
          profit_factor?: number | null
          sharpe?: number | null
          sortino?: number | null
          trades?: number
          win_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "backtest_results_backtest_id_fkey"
            columns: ["backtest_id"]
            isOneToOne: false
            referencedRelation: "backtests"
            referencedColumns: ["id"]
          },
        ]
      }
      backtest_runs: {
        Row: {
          cells_done: number
          cells_total: number
          comparison_id: string | null
          comparison_role: string | null
          created_at: string
          created_by: string | null
          engine_version: string
          error: string | null
          id: string
          label: string
          limitations: NonNullable<Json>
          oos_start: string | null
          period_end: string
          period_start: string
          progress: NonNullable<Json>
          quality_mode: string
          replay_version: string | null
          stage: string
          status: string
          symbols: string[]
          timeframes: string[]
          totals: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cells_done?: number
          cells_total?: number
          comparison_id?: string | null
          comparison_role?: string | null
          created_at?: string
          created_by?: string | null
          engine_version: string
          error?: string | null
          id?: string
          label: string
          limitations?: NonNullable<Json>
          oos_start?: string | null
          period_end: string
          period_start: string
          progress?: NonNullable<Json>
          quality_mode?: string
          replay_version?: string | null
          stage?: string
          status?: string
          symbols?: string[]
          timeframes?: string[]
          totals?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          cells_done?: number
          cells_total?: number
          comparison_id?: string | null
          comparison_role?: string | null
          created_at?: string
          created_by?: string | null
          engine_version?: string
          error?: string | null
          id?: string
          label?: string
          limitations?: NonNullable<Json>
          oos_start?: string | null
          period_end?: string
          period_start?: string
          progress?: NonNullable<Json>
          quality_mode?: string
          replay_version?: string | null
          stage?: string
          status?: string
          symbols?: string[]
          timeframes?: string[]
          totals?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      backtest_windows: {
        Row: {
          avg_r: number | null
          computed_at: string
          data_flags: string[]
          gross_mean_pct: number | null
          gross_sd_pct: number | null
          hit_rate_net_pct: number | null
          id: string
          is_oos_engine2: boolean
          max_dd_pts: number | null
          n_approved: number
          n_assets: number
          n_closed: number
          n_crosses_boundary: number
          n_embargo_dropped: number
          n_excluded: number
          n_independent: number
          n_raw: number
          net_policy_ci_hi_pct: number | null
          net_policy_ci_lo_pct: number | null
          net_policy_mean_pct: number | null
          net_policy_sd_pct: number | null
          net_stress_ci_hi_pct: number | null
          net_stress_ci_lo_pct: number | null
          net_stress_mean_pct: number | null
          net_stress_sd_pct: number | null
          profit_factor_net: number | null
          segment_id: number
          setup_id: string
          wf_run_id: string
          window_end: string
          window_idx: number
          window_start: string
          window_valid: boolean
        }
        ComputedFields: never
        Insert: {
          avg_r?: number | null
          computed_at?: string
          data_flags?: string[]
          gross_mean_pct?: number | null
          gross_sd_pct?: number | null
          hit_rate_net_pct?: number | null
          id?: string
          is_oos_engine2?: boolean
          max_dd_pts?: number | null
          n_approved?: number
          n_assets?: number
          n_closed?: number
          n_crosses_boundary?: number
          n_embargo_dropped?: number
          n_excluded?: number
          n_independent?: number
          n_raw?: number
          net_policy_ci_hi_pct?: number | null
          net_policy_ci_lo_pct?: number | null
          net_policy_mean_pct?: number | null
          net_policy_sd_pct?: number | null
          net_stress_ci_hi_pct?: number | null
          net_stress_ci_lo_pct?: number | null
          net_stress_mean_pct?: number | null
          net_stress_sd_pct?: number | null
          profit_factor_net?: number | null
          segment_id?: number
          setup_id: string
          wf_run_id: string
          window_end: string
          window_idx: number
          window_start: string
          window_valid?: boolean
        }
        Update: {
          avg_r?: number | null
          computed_at?: string
          data_flags?: string[]
          gross_mean_pct?: number | null
          gross_sd_pct?: number | null
          hit_rate_net_pct?: number | null
          id?: string
          is_oos_engine2?: boolean
          max_dd_pts?: number | null
          n_approved?: number
          n_assets?: number
          n_closed?: number
          n_crosses_boundary?: number
          n_embargo_dropped?: number
          n_excluded?: number
          n_independent?: number
          n_raw?: number
          net_policy_ci_hi_pct?: number | null
          net_policy_ci_lo_pct?: number | null
          net_policy_mean_pct?: number | null
          net_policy_sd_pct?: number | null
          net_stress_ci_hi_pct?: number | null
          net_stress_ci_lo_pct?: number | null
          net_stress_mean_pct?: number | null
          net_stress_sd_pct?: number | null
          profit_factor_net?: number | null
          segment_id?: number
          setup_id?: string
          wf_run_id?: string
          window_end?: string
          window_idx?: number
          window_start?: string
          window_valid?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "backtest_windows_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backtest_windows_wf_run_id_fkey"
            columns: ["wf_run_id"]
            isOneToOne: false
            referencedRelation: "v_setup_maturity"
            referencedColumns: ["wf_run_id"]
          },
          {
            foreignKeyName: "backtest_windows_wf_run_id_fkey"
            columns: ["wf_run_id"]
            isOneToOne: false
            referencedRelation: "wf_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      backtests: {
        Row: {
          created_at: string
          engine_version: string
          id: string
          name: string
          params: NonNullable<Json>
          period_end: string | null
          period_start: string | null
          sample_type: string
          setup_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          engine_version?: string
          id?: string
          name: string
          params?: NonNullable<Json>
          period_end?: string | null
          period_start?: string | null
          sample_type?: string
          setup_id?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          engine_version?: string
          id?: string
          name?: string
          params?: NonNullable<Json>
          period_end?: string | null
          period_start?: string | null
          sample_type?: string
          setup_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "backtests_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      candidate_outcomes: {
        Row: {
          analysis_mode: string
          asset_id: string
          backtest_run_id: string | null
          bars_to_outcome: number | null
          bars_tracked: number
          confidence_grade: string | null
          created_at: string
          decision_created_at: string | null
          decision_status: string
          details: NonNullable<Json>
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          entry_price: number
          episode_id: string | null
          episode_role: string
          episode_seq: number
          evaluated_at: string | null
          exit_price: number | null
          exit_ts: string | null
          first_hit: string | null
          gate_decision: string | null
          generated_at: string
          id: string
          is_shadow: boolean
          mae: number | null
          mae_r: number | null
          max_bars: number
          mfe: number | null
          mfe_r: number | null
          minutes_to_outcome: number | null
          observation_started_at: string | null
          opportunity_score: number | null
          outcome: string | null
          protection_score: number | null
          regime: Database["public"]["Enums"]["regime_type"] | null
          rejected_candidate_id: string | null
          result_r: number | null
          returns_by_horizon: NonNullable<Json>
          risk_per_unit: number | null
          sample_cohort: string
          sample_size: number
          setup_id: string | null
          signal_candle_at: string | null
          signal_id: string | null
          source: string
          status: string
          stop_price: number | null
          target_price: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analysis_mode?: string
          asset_id: string
          backtest_run_id?: string | null
          bars_to_outcome?: number | null
          bars_tracked?: number
          confidence_grade?: string | null
          created_at?: string
          decision_created_at?: string | null
          decision_status: string
          details?: NonNullable<Json>
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          entry_price: number
          episode_id?: string | null
          episode_role?: string
          episode_seq?: number
          evaluated_at?: string | null
          exit_price?: number | null
          exit_ts?: string | null
          first_hit?: string | null
          gate_decision?: string | null
          generated_at: string
          id?: string
          is_shadow?: boolean
          mae?: number | null
          mae_r?: number | null
          max_bars?: number
          mfe?: number | null
          mfe_r?: number | null
          minutes_to_outcome?: number | null
          observation_started_at?: string | null
          opportunity_score?: number | null
          outcome?: string | null
          protection_score?: number | null
          regime?: Database["public"]["Enums"]["regime_type"] | null
          rejected_candidate_id?: string | null
          result_r?: number | null
          returns_by_horizon?: NonNullable<Json>
          risk_per_unit?: number | null
          sample_cohort?: string
          sample_size?: number
          setup_id?: string | null
          signal_candle_at?: string | null
          signal_id?: string | null
          source: string
          status?: string
          stop_price?: number | null
          target_price?: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Update: {
          analysis_mode?: string
          asset_id?: string
          backtest_run_id?: string | null
          bars_to_outcome?: number | null
          bars_tracked?: number
          confidence_grade?: string | null
          created_at?: string
          decision_created_at?: string | null
          decision_status?: string
          details?: NonNullable<Json>
          direction?: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          entry_price?: number
          episode_id?: string | null
          episode_role?: string
          episode_seq?: number
          evaluated_at?: string | null
          exit_price?: number | null
          exit_ts?: string | null
          first_hit?: string | null
          gate_decision?: string | null
          generated_at?: string
          id?: string
          is_shadow?: boolean
          mae?: number | null
          mae_r?: number | null
          max_bars?: number
          mfe?: number | null
          mfe_r?: number | null
          minutes_to_outcome?: number | null
          observation_started_at?: string | null
          opportunity_score?: number | null
          outcome?: string | null
          protection_score?: number | null
          regime?: Database["public"]["Enums"]["regime_type"] | null
          rejected_candidate_id?: string | null
          result_r?: number | null
          returns_by_horizon?: NonNullable<Json>
          risk_per_unit?: number | null
          sample_cohort?: string
          sample_size?: number
          setup_id?: string | null
          signal_candle_at?: string | null
          signal_id?: string | null
          source?: string
          status?: string
          stop_price?: number | null
          target_price?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "candidate_outcomes_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_backtest_run_id_fkey"
            columns: ["backtest_run_id"]
            isOneToOne: false
            referencedRelation: "backtest_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_episode_id_fkey"
            columns: ["episode_id"]
            isOneToOne: false
            referencedRelation: "opportunity_episodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_rejected_candidate_id_fkey"
            columns: ["rejected_candidate_id"]
            isOneToOne: false
            referencedRelation: "rejected_candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      candles: {
        Row: {
          asset_id: string
          close: number
          created_at: string
          high: number
          id: number
          ingested_at: string
          low: number
          open: number
          provider: string | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          volume: number
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          close: number
          created_at?: string
          high: number
          id?: number
          ingested_at?: string
          low: number
          open: number
          provider?: string | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          volume?: number
        }
        Update: {
          asset_id?: string
          close?: number
          created_at?: string
          high?: number
          id?: number
          ingested_at?: string
          low?: number
          open?: number
          provider?: string | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
          ts?: string
          volume?: number
        }
        Relationships: [
          {
            foreignKeyName: "candles_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      candles_history: {
        Row: {
          asset_id: string
          close: number
          created_at: string
          high: number
          id: number
          ingested_at: string
          low: number
          open: number
          provider: string | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          volume: number
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          close: number
          created_at?: string
          high: number
          id?: number
          ingested_at?: string
          low: number
          open: number
          provider?: string | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          volume?: number
        }
        Update: {
          asset_id?: string
          close?: number
          created_at?: string
          high?: number
          id?: number
          ingested_at?: string
          low?: number
          open?: number
          provider?: string | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
          ts?: string
          volume?: number
        }
        Relationships: [
          {
            foreignKeyName: "candles_history_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      consulta_analog_stats: {
        Row: {
          cell: string
          ci_hi: number | null
          ci_lo: number | null
          confidence: string | null
          cost_bps: number
          direction: string
          first_date: string | null
          horizon: number
          id: number
          last_date: string | null
          mae_median: number | null
          mae_p90: number | null
          market: string
          mean_net: number | null
          median_abs_gross: number | null
          median_net: number | null
          n: number
          n_eff: number
          p10_net: number | null
          p90_net: number | null
          pct_fav: number | null
          run_id: string
          scope: string
          sd_net: number | null
          stop_rate: number | null
          symbol: string
          verdict: string | null
          worst_net: number | null
          z: number | null
        }
        ComputedFields: never
        Insert: {
          cell: string
          ci_hi?: number | null
          ci_lo?: number | null
          confidence?: string | null
          cost_bps: number
          direction: string
          first_date?: string | null
          horizon: number
          id?: number
          last_date?: string | null
          mae_median?: number | null
          mae_p90?: number | null
          market: string
          mean_net?: number | null
          median_abs_gross?: number | null
          median_net?: number | null
          n: number
          n_eff: number
          p10_net?: number | null
          p90_net?: number | null
          pct_fav?: number | null
          run_id: string
          scope: string
          sd_net?: number | null
          stop_rate?: number | null
          symbol: string
          verdict?: string | null
          worst_net?: number | null
          z?: number | null
        }
        Update: {
          cell?: string
          ci_hi?: number | null
          ci_lo?: number | null
          confidence?: string | null
          cost_bps?: number
          direction?: string
          first_date?: string | null
          horizon?: number
          id?: number
          last_date?: string | null
          mae_median?: number | null
          mae_p90?: number | null
          market?: string
          mean_net?: number | null
          median_abs_gross?: number | null
          median_net?: number | null
          n?: number
          n_eff?: number
          p10_net?: number | null
          p90_net?: number | null
          pct_fav?: number | null
          run_id?: string
          scope?: string
          sd_net?: number | null
          stop_rate?: number | null
          symbol?: string
          verdict?: string | null
          worst_net?: number | null
          z?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "consulta_analog_stats_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "consulta_runs"
            referencedColumns: ["run_id"]
          },
        ]
      }
      consulta_calibration: {
        Row: {
          bucket: string
          direction: string
          horizon: number
          id: number
          mae_median: number | null
          mae_p90: number | null
          market: string
          mean_net: number | null
          median_net: number | null
          n: number
          n_eff: number | null
          p10_net: number | null
          pct_fav: number | null
          run_id: string
          stop_rate: number | null
          worst_net: number | null
        }
        ComputedFields: never
        Insert: {
          bucket: string
          direction: string
          horizon: number
          id?: number
          mae_median?: number | null
          mae_p90?: number | null
          market: string
          mean_net?: number | null
          median_net?: number | null
          n: number
          n_eff?: number | null
          p10_net?: number | null
          pct_fav?: number | null
          run_id: string
          stop_rate?: number | null
          worst_net?: number | null
        }
        Update: {
          bucket?: string
          direction?: string
          horizon?: number
          id?: number
          mae_median?: number | null
          mae_p90?: number | null
          market?: string
          mean_net?: number | null
          median_net?: number | null
          n?: number
          n_eff?: number | null
          p10_net?: number | null
          pct_fav?: number | null
          run_id?: string
          stop_rate?: number | null
          worst_net?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "consulta_calibration_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "consulta_runs"
            referencedColumns: ["run_id"]
          },
        ]
      }
      consulta_power: {
        Row: {
          d1: number | null
          d1_h1: number | null
          d1_h2: number | null
          d2: number | null
          d2_h1: number | null
          d2_h2: number | null
          direction: string
          horizon: number
          id: number
          market: string
          neff_con: number | null
          neff_fav: number | null
          neff_notcon: number | null
          neff_notfav: number | null
          p1: number | null
          p1_holm: number | null
          p2: number | null
          p2_holm: number | null
          period_end: string | null
          period_start: string | null
          run_id: string
          split_date: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          d1?: number | null
          d1_h1?: number | null
          d1_h2?: number | null
          d2?: number | null
          d2_h1?: number | null
          d2_h2?: number | null
          direction: string
          horizon: number
          id?: number
          market: string
          neff_con?: number | null
          neff_fav?: number | null
          neff_notcon?: number | null
          neff_notfav?: number | null
          p1?: number | null
          p1_holm?: number | null
          p2?: number | null
          p2_holm?: number | null
          period_end?: string | null
          period_start?: string | null
          run_id: string
          split_date?: string | null
          status: string
        }
        Update: {
          d1?: number | null
          d1_h1?: number | null
          d1_h2?: number | null
          d2?: number | null
          d2_h1?: number | null
          d2_h2?: number | null
          direction?: string
          horizon?: number
          id?: number
          market?: string
          neff_con?: number | null
          neff_fav?: number | null
          neff_notcon?: number | null
          neff_notfav?: number | null
          p1?: number | null
          p1_holm?: number | null
          p2?: number | null
          p2_holm?: number | null
          period_end?: string | null
          period_start?: string | null
          run_id?: string
          split_date?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "consulta_power_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "consulta_runs"
            referencedColumns: ["run_id"]
          },
        ]
      }
      consulta_runs: {
        Row: {
          created_at: string
          data_through: string
          design_sha256: string
          method: NonNullable<Json>
          note: string | null
          run_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data_through: string
          design_sha256: string
          method: NonNullable<Json>
          note?: string | null
          run_id: string
        }
        Update: {
          created_at?: string
          data_through?: string
          design_sha256?: string
          method?: NonNullable<Json>
          note?: string | null
          run_id?: string
        }
        Relationships: []
      }
      data_providers: {
        Row: {
          base_url: string | null
          capabilities: NonNullable<Json>
          code: string
          created_at: string
          id: string
          is_active: boolean
          last_error: string | null
          last_success_at: string | null
          name: string
          priority: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_url?: string | null
          capabilities?: NonNullable<Json>
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          last_error?: string | null
          last_success_at?: string | null
          name: string
          priority?: number
          updated_at?: string
        }
        Update: {
          base_url?: string | null
          capabilities?: NonNullable<Json>
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          last_error?: string | null
          last_success_at?: string | null
          name?: string
          priority?: number
          updated_at?: string
        }
        Relationships: []
      }
      data_quality_acks: {
        Row: {
          check_code: string
          created_at: string
          id: string
          note: string
          symbol: string
          timeframe: string
          ts: string
        }
        ComputedFields: never
        Insert: {
          check_code: string
          created_at?: string
          id?: string
          note: string
          symbol: string
          timeframe: string
          ts: string
        }
        Update: {
          check_code?: string
          created_at?: string
          id?: string
          note?: string
          symbol?: string
          timeframe?: string
          ts?: string
        }
        Relationships: []
      }
      data_quality_checks: {
        Row: {
          acknowledged: boolean
          as_of_date: string
          asset_id: string | null
          check_code: string
          checked_at: string
          id: string
          market: string | null
          message: string
          metric: number | null
          n_affected: number
          rules_version: string
          run_id: string
          sample: NonNullable<Json>
          severity: string
          symbol: string | null
          threshold: number | null
          timeframe: string | null
          trigger: string
        }
        ComputedFields: never
        Insert: {
          acknowledged?: boolean
          as_of_date: string
          asset_id?: string | null
          check_code: string
          checked_at?: string
          id?: string
          market?: string | null
          message: string
          metric?: number | null
          n_affected?: number
          rules_version?: string
          run_id: string
          sample?: NonNullable<Json>
          severity: string
          symbol?: string | null
          threshold?: number | null
          timeframe?: string | null
          trigger?: string
        }
        Update: {
          acknowledged?: boolean
          as_of_date?: string
          asset_id?: string | null
          check_code?: string
          checked_at?: string
          id?: string
          market?: string | null
          message?: string
          metric?: number | null
          n_affected?: number
          rules_version?: string
          run_id?: string
          sample?: NonNullable<Json>
          severity?: string
          symbol?: string | null
          threshold?: number | null
          timeframe?: string | null
          trigger?: string
        }
        Relationships: [
          {
            foreignKeyName: "data_quality_checks_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_events: {
        Row: {
          actual_value: number | null
          code: string | null
          country: string
          created_at: string
          forecast_value: number | null
          id: string
          importance: string
          metadata: NonNullable<Json>
          previous_value: number | null
          scheduled_at: string
          source: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          actual_value?: number | null
          code?: string | null
          country?: string
          created_at?: string
          forecast_value?: number | null
          id?: string
          importance?: string
          metadata?: NonNullable<Json>
          previous_value?: number | null
          scheduled_at: string
          source?: string | null
          title: string
        }
        Update: {
          actual_value?: number | null
          code?: string | null
          country?: string
          created_at?: string
          forecast_value?: number | null
          id?: string
          importance?: string
          metadata?: NonNullable<Json>
          previous_value?: number | null
          scheduled_at?: string
          source?: string | null
          title?: string
        }
        Relationships: []
      }
      engine_health: {
        Row: {
          computed_at: string
          details: NonNullable<Json>
          engine_version: string
          environment: string
          expectancy: number | null
          id: number
          max_drawdown: number | null
          payoff: number | null
          period_end: string | null
          period_start: string | null
          profit_factor: number | null
          sample_size: number
          setup_id: string | null
          strategy_id: string | null
          win_rate: number | null
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          details?: NonNullable<Json>
          engine_version: string
          environment: string
          expectancy?: number | null
          id?: number
          max_drawdown?: number | null
          payoff?: number | null
          period_end?: string | null
          period_start?: string | null
          profit_factor?: number | null
          sample_size?: number
          setup_id?: string | null
          strategy_id?: string | null
          win_rate?: number | null
        }
        Update: {
          computed_at?: string
          details?: NonNullable<Json>
          engine_version?: string
          environment?: string
          expectancy?: number | null
          id?: number
          max_drawdown?: number | null
          payoff?: number | null
          period_end?: string | null
          period_start?: string | null
          profit_factor?: number | null
          sample_size?: number
          setup_id?: string | null
          strategy_id?: string | null
          win_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "engine_health_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine_health_strategy_id_fkey"
            columns: ["strategy_id"]
            isOneToOne: false
            referencedRelation: "strategies"
            referencedColumns: ["id"]
          },
        ]
      }
      engine_versions: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          frozen_at: string
          is_active: boolean
          label: string
          notes: string | null
          status: string
          validation_started_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          frozen_at?: string
          is_active?: boolean
          label: string
          notes?: string | null
          status?: string
          validation_started_at?: string
          version: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          frozen_at?: string
          is_active?: boolean
          label?: string
          notes?: string | null
          status?: string
          validation_started_at?: string
          version?: string
        }
        Relationships: []
      }
      engine2_signal_results: {
        Row: {
          asset_id: string
          computed_at: string
          cost_rate_round_trip: number
          decided_at: string
          direction: string
          e2_allowed: boolean
          e2_block_reason: string | null
          engine2_version: string
          entered_at: string | null
          entry_price: number | null
          episode_id: string | null
          episode_role: string | null
          evidence: string
          exit1_at: string | null
          exit1_price: number | null
          exit1_reason: string | null
          exit2_at: string | null
          exit2_price: number | null
          exit2_reason: string | null
          gross_ret1: number | null
          gross_ret2: number | null
          id: string
          is_in_sample: boolean
          market: string
          max_gap_pct: number | null
          mode: string
          net_ret1: number | null
          net_ret2: number | null
          outcome_id: string | null
          result_r1: number | null
          result_r2: number | null
          rule_params: NonNullable<Json>
          setup_id: string | null
          source_signal_id: string
          spread_bps_est: number | null
          status: string
          stop_price: number | null
          target_price: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          computed_at?: string
          cost_rate_round_trip: number
          decided_at: string
          direction: string
          e2_allowed: boolean
          e2_block_reason?: string | null
          engine2_version?: string
          entered_at?: string | null
          entry_price?: number | null
          episode_id?: string | null
          episode_role?: string | null
          evidence: string
          exit1_at?: string | null
          exit1_price?: number | null
          exit1_reason?: string | null
          exit2_at?: string | null
          exit2_price?: number | null
          exit2_reason?: string | null
          gross_ret1?: number | null
          gross_ret2?: number | null
          id?: string
          is_in_sample: boolean
          market: string
          max_gap_pct?: number | null
          mode: string
          net_ret1?: number | null
          net_ret2?: number | null
          outcome_id?: string | null
          result_r1?: number | null
          result_r2?: number | null
          rule_params: NonNullable<Json>
          setup_id?: string | null
          source_signal_id: string
          spread_bps_est?: number | null
          status: string
          stop_price?: number | null
          target_price?: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Update: {
          asset_id?: string
          computed_at?: string
          cost_rate_round_trip?: number
          decided_at?: string
          direction?: string
          e2_allowed?: boolean
          e2_block_reason?: string | null
          engine2_version?: string
          entered_at?: string | null
          entry_price?: number | null
          episode_id?: string | null
          episode_role?: string | null
          evidence?: string
          exit1_at?: string | null
          exit1_price?: number | null
          exit1_reason?: string | null
          exit2_at?: string | null
          exit2_price?: number | null
          exit2_reason?: string | null
          gross_ret1?: number | null
          gross_ret2?: number | null
          id?: string
          is_in_sample?: boolean
          market?: string
          max_gap_pct?: number | null
          mode?: string
          net_ret1?: number | null
          net_ret2?: number | null
          outcome_id?: string | null
          result_r1?: number | null
          result_r2?: number | null
          rule_params?: NonNullable<Json>
          setup_id?: string | null
          source_signal_id?: string
          spread_bps_est?: number | null
          status?: string
          stop_price?: number | null
          target_price?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
        }
        Relationships: [
          {
            foreignKeyName: "engine2_signal_results_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine2_signal_results_outcome_id_fkey"
            columns: ["outcome_id"]
            isOneToOne: false
            referencedRelation: "candidate_outcomes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine2_signal_results_outcome_id_fkey"
            columns: ["outcome_id"]
            isOneToOne: false
            referencedRelation: "v_candidate_outcomes_canonical"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine2_signal_results_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine2_signal_results_source_signal_id_fkey"
            columns: ["source_signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      execution_cost_policy: {
        Row: {
          cost_rate_round_trip: number
          created_at: string
          extra_spread_bps_round_trip: number
          id: string
          market: string
          note: string | null
          scenario: string
          spread_source: string | null
          valid_from: string
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          cost_rate_round_trip: number
          created_at?: string
          extra_spread_bps_round_trip?: number
          id?: string
          market: string
          note?: string | null
          scenario: string
          spread_source?: string | null
          valid_from: string
          valid_to?: string | null
        }
        Update: {
          cost_rate_round_trip?: number
          created_at?: string
          extra_spread_bps_round_trip?: number
          id?: string
          market?: string
          note?: string | null
          scenario?: string
          spread_source?: string | null
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: []
      }
      external_series: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          kind: string
          metadata: NonNullable<Json>
          name: string
          provider: string | null
          provider_symbol: string | null
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          kind?: string
          metadata?: NonNullable<Json>
          name: string
          provider?: string | null
          provider_symbol?: string | null
          unit?: string | null
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          kind?: string
          metadata?: NonNullable<Json>
          name?: string
          provider?: string | null
          provider_symbol?: string | null
          unit?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      external_series_points: {
        Row: {
          created_at: string
          id: number
          metadata: NonNullable<Json>
          series_id: string
          ts: string
          value: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          metadata?: NonNullable<Json>
          series_id: string
          ts: string
          value: number
        }
        Update: {
          created_at?: string
          id?: number
          metadata?: NonNullable<Json>
          series_id?: string
          ts?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "external_series_points_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "external_series"
            referencedColumns: ["id"]
          },
        ]
      }
      indicators: {
        Row: {
          asset_id: string
          calc_version: string
          computed_at: string
          created_at: string
          id: number
          params: NonNullable<Json>
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          values: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          calc_version?: string
          computed_at?: string
          created_at?: string
          id?: number
          params?: NonNullable<Json>
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
          values?: NonNullable<Json>
        }
        Update: {
          asset_id?: string
          calc_version?: string
          computed_at?: string
          created_at?: string
          id?: number
          params?: NonNullable<Json>
          timeframe?: Database["public"]["Enums"]["timeframe"]
          ts?: string
          values?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "indicators_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      ingestion_runs: {
        Row: {
          asset_id: string | null
          candles_fetched: number
          candles_inserted: number
          created_at: string
          details: NonNullable<Json>
          duplicates_skipped: number
          duration_ms: number | null
          error: string | null
          finished_at: string | null
          gaps_detected: number
          id: string
          provider: string
          started_at: string
          status: string
          timeframe: Database["public"]["Enums"]["timeframe"] | null
          trigger: string
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          candles_fetched?: number
          candles_inserted?: number
          created_at?: string
          details?: NonNullable<Json>
          duplicates_skipped?: number
          duration_ms?: number | null
          error?: string | null
          finished_at?: string | null
          gaps_detected?: number
          id?: string
          provider: string
          started_at?: string
          status?: string
          timeframe?: Database["public"]["Enums"]["timeframe"] | null
          trigger?: string
        }
        Update: {
          asset_id?: string | null
          candles_fetched?: number
          candles_inserted?: number
          created_at?: string
          details?: NonNullable<Json>
          duplicates_skipped?: number
          duration_ms?: number | null
          error?: string | null
          finished_at?: string | null
          gaps_detected?: number
          id?: string
          provider?: string
          started_at?: string
          status?: string
          timeframe?: Database["public"]["Enums"]["timeframe"] | null
          trigger?: string
        }
        Relationships: [
          {
            foreignKeyName: "ingestion_runs_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      market_regimes: {
        Row: {
          asset_id: string | null
          confidence: number
          created_at: string
          details: NonNullable<Json>
          id: number
          regime: Database["public"]["Enums"]["regime_type"]
          scope: string
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts: string
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          confidence?: number
          created_at?: string
          details?: NonNullable<Json>
          id?: number
          regime: Database["public"]["Enums"]["regime_type"]
          scope?: string
          timeframe: Database["public"]["Enums"]["timeframe"]
          ts?: string
        }
        Update: {
          asset_id?: string | null
          confidence?: number
          created_at?: string
          details?: NonNullable<Json>
          id?: number
          regime?: Database["public"]["Enums"]["regime_type"]
          scope?: string
          timeframe?: Database["public"]["Enums"]["timeframe"]
          ts?: string
        }
        Relationships: [
          {
            foreignKeyName: "market_regimes_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunity_episodes: {
        Row: {
          asset_id: string
          closed_at: string | null
          closed_reason: string | null
          created_at: string
          details: NonNullable<Json>
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          id: string
          is_shadow: boolean
          last_signal_at: string
          primary_outcome_id: string | null
          setup_id: string | null
          signals_count: number
          started_at: string
          status: string
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          closed_at?: string | null
          closed_reason?: string | null
          created_at?: string
          details?: NonNullable<Json>
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          id?: string
          is_shadow?: boolean
          last_signal_at: string
          primary_outcome_id?: string | null
          setup_id?: string | null
          signals_count?: number
          started_at: string
          status?: string
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Update: {
          asset_id?: string
          closed_at?: string | null
          closed_reason?: string | null
          created_at?: string
          details?: NonNullable<Json>
          direction?: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          id?: string
          is_shadow?: boolean
          last_signal_at?: string
          primary_outcome_id?: string | null
          setup_id?: string | null
          signals_count?: number
          started_at?: string
          status?: string
          timeframe?: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_episodes_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_episodes_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      paper_trades: {
        Row: {
          asset_id: string
          closed_at: string | null
          created_at: string
          direction: Database["public"]["Enums"]["trade_direction"]
          duration_minutes: number | null
          entry_price: number
          exit_price: number | null
          id: string
          mae: number | null
          mfe: number | null
          notes: string | null
          opened_at: string
          quantity: number
          result_amount: number | null
          result_pct: number | null
          risk_amount: number | null
          signal_id: string | null
          status: Database["public"]["Enums"]["trade_status"]
          stop_price: number | null
          target_price: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          closed_at?: string | null
          created_at?: string
          direction: Database["public"]["Enums"]["trade_direction"]
          duration_minutes?: number | null
          entry_price: number
          exit_price?: number | null
          id?: string
          mae?: number | null
          mfe?: number | null
          notes?: string | null
          opened_at?: string
          quantity?: number
          result_amount?: number | null
          result_pct?: number | null
          risk_amount?: number | null
          signal_id?: string | null
          status?: Database["public"]["Enums"]["trade_status"]
          stop_price?: number | null
          target_price?: number | null
          updated_at?: string
        }
        Update: {
          asset_id?: string
          closed_at?: string | null
          created_at?: string
          direction?: Database["public"]["Enums"]["trade_direction"]
          duration_minutes?: number | null
          entry_price?: number
          exit_price?: number | null
          id?: string
          mae?: number | null
          mfe?: number | null
          notes?: string | null
          opened_at?: string
          quantity?: number
          result_amount?: number | null
          result_pct?: number | null
          risk_amount?: number | null
          signal_id?: string | null
          status?: Database["public"]["Enums"]["trade_status"]
          stop_price?: number | null
          target_price?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "paper_trades_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paper_trades_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      performance_metrics: {
        Row: {
          computed_at: string
          id: number
          metrics: NonNullable<Json>
          period_end: string | null
          period_start: string | null
          scope: string
          scope_key: string | null
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          id?: number
          metrics?: NonNullable<Json>
          period_end?: string | null
          period_start?: string | null
          scope?: string
          scope_key?: string | null
        }
        Update: {
          computed_at?: string
          id?: number
          metrics?: NonNullable<Json>
          period_end?: string | null
          period_start?: string | null
          scope?: string
          scope_key?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      real_validation_trades: {
        Row: {
          actual_entry: number
          asset_id: string
          closed_at: string | null
          confidence_grade: string | null
          costs: number
          created_at: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string | null
          exit_price: number | null
          expected_entry: number | null
          id: string
          latency_ms: number | null
          notes: string | null
          opened_at: string
          opportunity_score: number | null
          protection_score: number | null
          quantity: number
          result_amount: number | null
          result_r: number | null
          setup_id: string | null
          signal_id: string | null
          slippage: number | null
          status: Database["public"]["Enums"]["trade_status"]
          stop_price: number | null
          target_price: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          actual_entry: number
          asset_id: string
          closed_at?: string | null
          confidence_grade?: string | null
          costs?: number
          created_at?: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string | null
          exit_price?: number | null
          expected_entry?: number | null
          id?: string
          latency_ms?: number | null
          notes?: string | null
          opened_at?: string
          opportunity_score?: number | null
          protection_score?: number | null
          quantity?: number
          result_amount?: number | null
          result_r?: number | null
          setup_id?: string | null
          signal_id?: string | null
          slippage?: number | null
          status?: Database["public"]["Enums"]["trade_status"]
          stop_price?: number | null
          target_price?: number | null
          updated_at?: string
        }
        Update: {
          actual_entry?: number
          asset_id?: string
          closed_at?: string | null
          confidence_grade?: string | null
          costs?: number
          created_at?: string
          direction?: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string | null
          exit_price?: number | null
          expected_entry?: number | null
          id?: string
          latency_ms?: number | null
          notes?: string | null
          opened_at?: string
          opportunity_score?: number | null
          protection_score?: number | null
          quantity?: number
          result_amount?: number | null
          result_r?: number | null
          setup_id?: string | null
          signal_id?: string | null
          slippage?: number | null
          status?: Database["public"]["Enums"]["trade_status"]
          stop_price?: number | null
          target_price?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "real_validation_trades_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "real_validation_trades_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "real_validation_trades_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      rejected_candidates: {
        Row: {
          analysis_mode: string
          analysis_run_id: string | null
          asset_id: string
          confidence_grade: string | null
          created_at: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          evaluated_at: string | null
          evaluation_details: NonNullable<Json>
          generated_at: string
          hypothetical_exit_price: number | null
          hypothetical_hit_stop: boolean | null
          hypothetical_hit_target: boolean | null
          hypothetical_result_r: number | null
          hypothetical_was_correct: boolean | null
          id: string
          indicators_snapshot: NonNullable<Json>
          opportunity_score: number
          params_snapshot: NonNullable<Json>
          price: number
          protection_score: number | null
          regime: Database["public"]["Enums"]["regime_type"] | null
          rejected_stage: string
          rejection_reasons: string[]
          risk_reward: number | null
          sample_size: number
          setup_id: string | null
          stop_price: number | null
          target_price: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        ComputedFields: never
        Insert: {
          analysis_mode?: string
          analysis_run_id?: string | null
          asset_id: string
          confidence_grade?: string | null
          created_at?: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          evaluated_at?: string | null
          evaluation_details?: NonNullable<Json>
          generated_at?: string
          hypothetical_exit_price?: number | null
          hypothetical_hit_stop?: boolean | null
          hypothetical_hit_target?: boolean | null
          hypothetical_result_r?: number | null
          hypothetical_was_correct?: boolean | null
          id?: string
          indicators_snapshot?: NonNullable<Json>
          opportunity_score?: number
          params_snapshot?: NonNullable<Json>
          price: number
          protection_score?: number | null
          regime?: Database["public"]["Enums"]["regime_type"] | null
          rejected_stage: string
          rejection_reasons?: string[]
          risk_reward?: number | null
          sample_size?: number
          setup_id?: string | null
          stop_price?: number | null
          target_price?: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Update: {
          analysis_mode?: string
          analysis_run_id?: string | null
          asset_id?: string
          confidence_grade?: string | null
          created_at?: string
          direction?: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          evaluated_at?: string | null
          evaluation_details?: NonNullable<Json>
          generated_at?: string
          hypothetical_exit_price?: number | null
          hypothetical_hit_stop?: boolean | null
          hypothetical_hit_target?: boolean | null
          hypothetical_result_r?: number | null
          hypothetical_was_correct?: boolean | null
          id?: string
          indicators_snapshot?: NonNullable<Json>
          opportunity_score?: number
          params_snapshot?: NonNullable<Json>
          price?: number
          protection_score?: number | null
          regime?: Database["public"]["Enums"]["regime_type"] | null
          rejected_stage?: string
          rejection_reasons?: string[]
          risk_reward?: number | null
          sample_size?: number
          setup_id?: string | null
          stop_price?: number | null
          target_price?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
        }
        Relationships: [
          {
            foreignKeyName: "rejected_candidates_analysis_run_id_fkey"
            columns: ["analysis_run_id"]
            isOneToOne: false
            referencedRelation: "analysis_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rejected_candidates_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rejected_candidates_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      replay_outcomes: {
        Row: {
          analysis_mode: string
          asset_id: string
          backtest_run_id: string | null
          bars_to_outcome: number | null
          bars_tracked: number
          confidence_grade: string | null
          created_at: string
          decision_created_at: string | null
          decision_status: string
          details: NonNullable<Json>
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          entry_price: number
          episode_id: string | null
          episode_role: string
          episode_seq: number
          evaluated_at: string | null
          exit_price: number | null
          exit_ts: string | null
          first_hit: string | null
          gate_decision: string | null
          generated_at: string
          id: string
          is_shadow: boolean
          mae: number | null
          mae_r: number | null
          max_bars: number
          mfe: number | null
          mfe_r: number | null
          minutes_to_outcome: number | null
          observation_started_at: string | null
          opportunity_score: number | null
          outcome: string | null
          protection_score: number | null
          regime: Database["public"]["Enums"]["regime_type"] | null
          rejected_candidate_id: string | null
          replay_version: string
          result_r: number | null
          returns_by_horizon: NonNullable<Json>
          risk_per_unit: number | null
          sample_cohort: string
          sample_size: number
          setup_id: string | null
          signal_candle_at: string | null
          signal_id: string | null
          source: string
          status: string
          stop_price: number | null
          target_price: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analysis_mode?: string
          asset_id: string
          backtest_run_id?: string | null
          bars_to_outcome?: number | null
          bars_tracked?: number
          confidence_grade?: string | null
          created_at?: string
          decision_created_at?: string | null
          decision_status: string
          details?: NonNullable<Json>
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          entry_price: number
          episode_id?: string | null
          episode_role?: string
          episode_seq?: number
          evaluated_at?: string | null
          exit_price?: number | null
          exit_ts?: string | null
          first_hit?: string | null
          gate_decision?: string | null
          generated_at: string
          id?: string
          is_shadow?: boolean
          mae?: number | null
          mae_r?: number | null
          max_bars?: number
          mfe?: number | null
          mfe_r?: number | null
          minutes_to_outcome?: number | null
          observation_started_at?: string | null
          opportunity_score?: number | null
          outcome?: string | null
          protection_score?: number | null
          regime?: Database["public"]["Enums"]["regime_type"] | null
          rejected_candidate_id?: string | null
          replay_version?: string
          result_r?: number | null
          returns_by_horizon?: NonNullable<Json>
          risk_per_unit?: number | null
          sample_cohort?: string
          sample_size?: number
          setup_id?: string | null
          signal_candle_at?: string | null
          signal_id?: string | null
          source: string
          status?: string
          stop_price?: number | null
          target_price?: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Update: {
          analysis_mode?: string
          asset_id?: string
          backtest_run_id?: string | null
          bars_to_outcome?: number | null
          bars_tracked?: number
          confidence_grade?: string | null
          created_at?: string
          decision_created_at?: string | null
          decision_status?: string
          details?: NonNullable<Json>
          direction?: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          entry_price?: number
          episode_id?: string | null
          episode_role?: string
          episode_seq?: number
          evaluated_at?: string | null
          exit_price?: number | null
          exit_ts?: string | null
          first_hit?: string | null
          gate_decision?: string | null
          generated_at?: string
          id?: string
          is_shadow?: boolean
          mae?: number | null
          mae_r?: number | null
          max_bars?: number
          mfe?: number | null
          mfe_r?: number | null
          minutes_to_outcome?: number | null
          observation_started_at?: string | null
          opportunity_score?: number | null
          outcome?: string | null
          protection_score?: number | null
          regime?: Database["public"]["Enums"]["regime_type"] | null
          rejected_candidate_id?: string | null
          replay_version?: string
          result_r?: number | null
          returns_by_horizon?: NonNullable<Json>
          risk_per_unit?: number | null
          sample_cohort?: string
          sample_size?: number
          setup_id?: string | null
          signal_candle_at?: string | null
          signal_id?: string | null
          source?: string
          status?: string
          stop_price?: number | null
          target_price?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Relationships: []
      }
      research_forward_events: {
        Row: {
          bar_ts: string
          bars_held: number | null
          cost_base_bps: number | null
          cost_stress_bps: number | null
          details: NonNullable<Json>
          entry_price: number | null
          entry_ts: string | null
          event_type: string
          exit_reason: string | null
          exit_signal_ts: string | null
          gross_pct: number | null
          id: string
          net_base_pct: number | null
          net_stress_pct: number | null
          price: number
          recorded_at: string
          setup_code: string
          signal_ts: string | null
          symbol: string
          timeframe: string
        }
        ComputedFields: never
        Insert: {
          bar_ts: string
          bars_held?: number | null
          cost_base_bps?: number | null
          cost_stress_bps?: number | null
          details?: NonNullable<Json>
          entry_price?: number | null
          entry_ts?: string | null
          event_type: string
          exit_reason?: string | null
          exit_signal_ts?: string | null
          gross_pct?: number | null
          id?: string
          net_base_pct?: number | null
          net_stress_pct?: number | null
          price: number
          recorded_at?: string
          setup_code: string
          signal_ts?: string | null
          symbol: string
          timeframe?: string
        }
        Update: {
          bar_ts?: string
          bars_held?: number | null
          cost_base_bps?: number | null
          cost_stress_bps?: number | null
          details?: NonNullable<Json>
          entry_price?: number | null
          entry_ts?: string | null
          event_type?: string
          exit_reason?: string | null
          exit_signal_ts?: string | null
          gross_pct?: number | null
          id?: string
          net_base_pct?: number | null
          net_stress_pct?: number | null
          price?: number
          recorded_at?: string
          setup_code?: string
          signal_ts?: string | null
          symbol?: string
          timeframe?: string
        }
        Relationships: [
          {
            foreignKeyName: "research_forward_events_setup_code_fkey"
            columns: ["setup_code"]
            isOneToOne: false
            referencedRelation: "research_setups"
            referencedColumns: ["code"]
          },
        ]
      }
      research_monthly_portfolios: {
        Row: {
          code: string
          costs: NonNullable<Json>
          created_at: string
          forward_from: string
          holdout: NonNullable<Json>
          kill_rule: NonNullable<Json>
          market: string
          name: string
          note: string | null
          prereg_path: string
          prereg_sha256: string
          rules: NonNullable<Json>
          usage_tier: string
        }
        ComputedFields: never
        Insert: {
          code: string
          costs: NonNullable<Json>
          created_at?: string
          forward_from: string
          holdout: NonNullable<Json>
          kill_rule: NonNullable<Json>
          market?: string
          name: string
          note?: string | null
          prereg_path: string
          prereg_sha256: string
          rules: NonNullable<Json>
          usage_tier?: string
        }
        Update: {
          code?: string
          costs?: NonNullable<Json>
          created_at?: string
          forward_from?: string
          holdout?: NonNullable<Json>
          kill_rule?: NonNullable<Json>
          market?: string
          name?: string
          note?: string | null
          prereg_path?: string
          prereg_sha256?: string
          rules?: NonNullable<Json>
          usage_tier?: string
        }
        Relationships: []
      }
      research_monthly_rebalances: {
        Row: {
          as_of_date: string
          asset_signals: NonNullable<Json>
          computed_at: string
          exec_date: string
          id: string
          is_live: boolean
          month_key: string
          month_return_base_pct: number | null
          month_return_stress_pct: number | null
          nav_base: number
          nav_stress: number
          portfolio_code: string
          signal_date: string
          tbill_return_pct: number | null
          turnover_pct: number | null
          weights: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          as_of_date: string
          asset_signals: NonNullable<Json>
          computed_at?: string
          exec_date: string
          id?: string
          is_live?: boolean
          month_key: string
          month_return_base_pct?: number | null
          month_return_stress_pct?: number | null
          nav_base: number
          nav_stress: number
          portfolio_code: string
          signal_date: string
          tbill_return_pct?: number | null
          turnover_pct?: number | null
          weights: NonNullable<Json>
        }
        Update: {
          as_of_date?: string
          asset_signals?: NonNullable<Json>
          computed_at?: string
          exec_date?: string
          id?: string
          is_live?: boolean
          month_key?: string
          month_return_base_pct?: number | null
          month_return_stress_pct?: number | null
          nav_base?: number
          nav_stress?: number
          portfolio_code?: string
          signal_date?: string
          tbill_return_pct?: number | null
          turnover_pct?: number | null
          weights?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "research_monthly_rebalances_portfolio_code_fkey"
            columns: ["portfolio_code"]
            isOneToOne: false
            referencedRelation: "research_monthly_portfolios"
            referencedColumns: ["code"]
          },
        ]
      }
      research_monthly_snapshots: {
        Row: {
          as_of_date: string
          combined_70_30: NonNullable<Json>
          computed_at: string
          core_metrics: NonNullable<Json>
          current_month: string
          current_weights: NonNullable<Json>
          irx_date: string | null
          irx_rate_pct: number | null
          next_signal_preview: NonNullable<Json>
          portfolio_code: string
        }
        ComputedFields: never
        Insert: {
          as_of_date: string
          combined_70_30: NonNullable<Json>
          computed_at?: string
          core_metrics: NonNullable<Json>
          current_month: string
          current_weights: NonNullable<Json>
          irx_date?: string | null
          irx_rate_pct?: number | null
          next_signal_preview: NonNullable<Json>
          portfolio_code: string
        }
        Update: {
          as_of_date?: string
          combined_70_30?: NonNullable<Json>
          computed_at?: string
          core_metrics?: NonNullable<Json>
          current_month?: string
          current_weights?: NonNullable<Json>
          irx_date?: string | null
          irx_rate_pct?: number | null
          next_signal_preview?: NonNullable<Json>
          portfolio_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "research_monthly_snapshots_portfolio_code_fkey"
            columns: ["portfolio_code"]
            isOneToOne: true
            referencedRelation: "research_monthly_portfolios"
            referencedColumns: ["code"]
          },
        ]
      }
      research_setups: {
        Row: {
          code: string
          costs: NonNullable<Json>
          created_at: string
          forward_from: string
          fwd_required: number
          holdout: NonNullable<Json>
          kill_rule: NonNullable<Json>
          market: string
          name: string
          note: string | null
          prereg_path: string
          prereg_sha256: string
          rules: NonNullable<Json>
          timeframe: string
          usage_tier: string
        }
        ComputedFields: never
        Insert: {
          code: string
          costs: NonNullable<Json>
          created_at?: string
          forward_from: string
          fwd_required: number
          holdout: NonNullable<Json>
          kill_rule: NonNullable<Json>
          market: string
          name: string
          note?: string | null
          prereg_path: string
          prereg_sha256: string
          rules: NonNullable<Json>
          timeframe: string
          usage_tier: string
        }
        Update: {
          code?: string
          costs?: NonNullable<Json>
          created_at?: string
          forward_from?: string
          fwd_required?: number
          holdout?: NonNullable<Json>
          kill_rule?: NonNullable<Json>
          market?: string
          name?: string
          note?: string | null
          prereg_path?: string
          prereg_sha256?: string
          rules?: NonNullable<Json>
          timeframe?: string
          usage_tier?: string
        }
        Relationships: []
      }
      risk_analysis: {
        Row: {
          atr: number | null
          consecutive_losses: number
          correlation_exposure: number | null
          created_at: string
          decision: Database["public"]["Enums"]["gate_decision"]
          details: NonNullable<Json>
          id: string
          liquidity_score: number | null
          reasons: string[]
          risk_reward: number | null
          signal_id: string
          stop_distance_pct: number | null
          strategy_drawdown: number | null
          target_distance_pct: number | null
          volatility: number | null
        }
        ComputedFields: never
        Insert: {
          atr?: number | null
          consecutive_losses?: number
          correlation_exposure?: number | null
          created_at?: string
          decision?: Database["public"]["Enums"]["gate_decision"]
          details?: NonNullable<Json>
          id?: string
          liquidity_score?: number | null
          reasons?: string[]
          risk_reward?: number | null
          signal_id: string
          stop_distance_pct?: number | null
          strategy_drawdown?: number | null
          target_distance_pct?: number | null
          volatility?: number | null
        }
        Update: {
          atr?: number | null
          consecutive_losses?: number
          correlation_exposure?: number | null
          created_at?: string
          decision?: Database["public"]["Enums"]["gate_decision"]
          details?: NonNullable<Json>
          id?: string
          liquidity_score?: number | null
          reasons?: string[]
          risk_reward?: number | null
          signal_id?: string
          stop_distance_pct?: number | null
          strategy_drawdown?: number | null
          target_distance_pct?: number | null
          volatility?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "risk_analysis_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      setup_holdout_results: {
        Row: {
          base_ci_hi_pct: number | null
          base_ci_lo_pct: number | null
          base_mean_pct: number | null
          base_sd_pct: number | null
          cells_tested: number
          computed_at: string
          cutoff_date: string
          details: NonNullable<Json>
          engine_version: string
          h1_mean_pct: number | null
          h1_n: number | null
          h2_mean_pct: number | null
          h2_n: number | null
          half_split_date: string | null
          holm_p_base: number | null
          holm_p_stress: number | null
          id: string
          long_mean_pct: number | null
          long_n: number | null
          market: string
          method_version: string
          n: number
          n_approved: number | null
          p_one_sided_base: number | null
          p_one_sided_stress: number | null
          range_start: string
          setup_code: string
          setup_id: string
          short_mean_pct: number | null
          short_n: number | null
          stress_ci_hi_pct: number | null
          stress_ci_lo_pct: number | null
          stress_mean_pct: number | null
          stress_sd_pct: number | null
          timeframe: string
          windows_pos: number | null
          windows_valid: number | null
        }
        ComputedFields: never
        Insert: {
          base_ci_hi_pct?: number | null
          base_ci_lo_pct?: number | null
          base_mean_pct?: number | null
          base_sd_pct?: number | null
          cells_tested: number
          computed_at?: string
          cutoff_date: string
          details?: NonNullable<Json>
          engine_version: string
          h1_mean_pct?: number | null
          h1_n?: number | null
          h2_mean_pct?: number | null
          h2_n?: number | null
          half_split_date?: string | null
          holm_p_base?: number | null
          holm_p_stress?: number | null
          id?: string
          long_mean_pct?: number | null
          long_n?: number | null
          market: string
          method_version: string
          n: number
          n_approved?: number | null
          p_one_sided_base?: number | null
          p_one_sided_stress?: number | null
          range_start: string
          setup_code: string
          setup_id: string
          short_mean_pct?: number | null
          short_n?: number | null
          stress_ci_hi_pct?: number | null
          stress_ci_lo_pct?: number | null
          stress_mean_pct?: number | null
          stress_sd_pct?: number | null
          timeframe: string
          windows_pos?: number | null
          windows_valid?: number | null
        }
        Update: {
          base_ci_hi_pct?: number | null
          base_ci_lo_pct?: number | null
          base_mean_pct?: number | null
          base_sd_pct?: number | null
          cells_tested?: number
          computed_at?: string
          cutoff_date?: string
          details?: NonNullable<Json>
          engine_version?: string
          h1_mean_pct?: number | null
          h1_n?: number | null
          h2_mean_pct?: number | null
          h2_n?: number | null
          half_split_date?: string | null
          holm_p_base?: number | null
          holm_p_stress?: number | null
          id?: string
          long_mean_pct?: number | null
          long_n?: number | null
          market?: string
          method_version?: string
          n?: number
          n_approved?: number | null
          p_one_sided_base?: number | null
          p_one_sided_stress?: number | null
          range_start?: string
          setup_code?: string
          setup_id?: string
          short_mean_pct?: number | null
          short_n?: number | null
          stress_ci_hi_pct?: number | null
          stress_ci_lo_pct?: number | null
          stress_mean_pct?: number | null
          stress_sd_pct?: number | null
          timeframe?: string
          windows_pos?: number | null
          windows_valid?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "setup_holdout_results_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      setup_maturity: {
        Row: {
          as_of_date: string
          computed_at: string
          dq_blocked: boolean
          dq_flags: string[]
          engine_version: string
          fwd_net_ci_hi_pct: number | null
          fwd_net_ci_lo_pct: number | null
          fwd_net_mean_pct: number | null
          gate_flags: string[]
          hist_net_ci_hi_pct: number | null
          hist_net_ci_lo_pct: number | null
          hist_net_mean_pct: number | null
          hist_source: string | null
          hist_stress_ci_hi_pct: number | null
          hist_stress_ci_lo_pct: number | null
          hist_stress_mean_pct: number | null
          id: string
          market: string
          multiple_testing_note: string | null
          n_fwd: number | null
          n_hist: number | null
          reason: string
          rules_version: string
          run_id: string
          setup_code: string
          setup_id: string
          stage: string
          stage_before_dq: string | null
          stage_historical: string | null
          timeframe: string
          trigger: string
          wf_pct_windows_pos: number | null
          wf_run_id: string | null
          wf_windows: number | null
          wf_windows_pos: number | null
          wf_windows_pos_stress: number | null
          wf_windows_valid: number | null
        }
        ComputedFields: never
        Insert: {
          as_of_date: string
          computed_at?: string
          dq_blocked?: boolean
          dq_flags?: string[]
          engine_version: string
          fwd_net_ci_hi_pct?: number | null
          fwd_net_ci_lo_pct?: number | null
          fwd_net_mean_pct?: number | null
          gate_flags?: string[]
          hist_net_ci_hi_pct?: number | null
          hist_net_ci_lo_pct?: number | null
          hist_net_mean_pct?: number | null
          hist_source?: string | null
          hist_stress_ci_hi_pct?: number | null
          hist_stress_ci_lo_pct?: number | null
          hist_stress_mean_pct?: number | null
          id?: string
          market: string
          multiple_testing_note?: string | null
          n_fwd?: number | null
          n_hist?: number | null
          reason: string
          rules_version?: string
          run_id: string
          setup_code: string
          setup_id: string
          stage: string
          stage_before_dq?: string | null
          stage_historical?: string | null
          timeframe: string
          trigger?: string
          wf_pct_windows_pos?: number | null
          wf_run_id?: string | null
          wf_windows?: number | null
          wf_windows_pos?: number | null
          wf_windows_pos_stress?: number | null
          wf_windows_valid?: number | null
        }
        Update: {
          as_of_date?: string
          computed_at?: string
          dq_blocked?: boolean
          dq_flags?: string[]
          engine_version?: string
          fwd_net_ci_hi_pct?: number | null
          fwd_net_ci_lo_pct?: number | null
          fwd_net_mean_pct?: number | null
          gate_flags?: string[]
          hist_net_ci_hi_pct?: number | null
          hist_net_ci_lo_pct?: number | null
          hist_net_mean_pct?: number | null
          hist_source?: string | null
          hist_stress_ci_hi_pct?: number | null
          hist_stress_ci_lo_pct?: number | null
          hist_stress_mean_pct?: number | null
          id?: string
          market?: string
          multiple_testing_note?: string | null
          n_fwd?: number | null
          n_hist?: number | null
          reason?: string
          rules_version?: string
          run_id?: string
          setup_code?: string
          setup_id?: string
          stage?: string
          stage_before_dq?: string | null
          stage_historical?: string | null
          timeframe?: string
          trigger?: string
          wf_pct_windows_pos?: number | null
          wf_run_id?: string | null
          wf_windows?: number | null
          wf_windows_pos?: number | null
          wf_windows_pos_stress?: number | null
          wf_windows_valid?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "setup_maturity_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      setup_usage_tiers: {
        Row: {
          as_of_date: string
          computed_at: string
          engine_version: string
          fwd_progress: number
          fwd_required: number
          holdout_method_version: string | null
          holdout_pass: boolean
          id: string
          market: string
          maturity_id: string | null
          maturity_run_id: string
          posterior_lo_pct: number | null
          posterior_mean_pct: number | null
          reason: string
          rules_version: string
          setup_code: string
          setup_id: string
          timeframe: string
          usage_tier: string
        }
        ComputedFields: never
        Insert: {
          as_of_date: string
          computed_at?: string
          engine_version: string
          fwd_progress?: number
          fwd_required?: number
          holdout_method_version?: string | null
          holdout_pass?: boolean
          id?: string
          market: string
          maturity_id?: string | null
          maturity_run_id: string
          posterior_lo_pct?: number | null
          posterior_mean_pct?: number | null
          reason: string
          rules_version: string
          setup_code: string
          setup_id: string
          timeframe: string
          usage_tier: string
        }
        Update: {
          as_of_date?: string
          computed_at?: string
          engine_version?: string
          fwd_progress?: number
          fwd_required?: number
          holdout_method_version?: string | null
          holdout_pass?: boolean
          id?: string
          market?: string
          maturity_id?: string | null
          maturity_run_id?: string
          posterior_lo_pct?: number | null
          posterior_mean_pct?: number | null
          reason?: string
          rules_version?: string
          setup_code?: string
          setup_id?: string
          timeframe?: string
          usage_tier?: string
        }
        Relationships: [
          {
            foreignKeyName: "setup_usage_tiers_maturity_id_fkey"
            columns: ["maturity_id"]
            isOneToOne: false
            referencedRelation: "setup_maturity"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_usage_tiers_maturity_id_fkey"
            columns: ["maturity_id"]
            isOneToOne: false
            referencedRelation: "v_setup_maturity_latest"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_usage_tiers_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      setups: {
        Row: {
          allowed_regimes: Database["public"]["Enums"]["regime_type"][]
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          rules: NonNullable<Json>
          status: Database["public"]["Enums"]["engine_status"]
          status_reason: string | null
          status_updated_at: string
          strategy_id: string | null
          timeframes: Database["public"]["Enums"]["timeframe"][]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed_regimes?: Database["public"]["Enums"]["regime_type"][]
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          rules?: NonNullable<Json>
          status?: Database["public"]["Enums"]["engine_status"]
          status_reason?: string | null
          status_updated_at?: string
          strategy_id?: string | null
          timeframes?: Database["public"]["Enums"]["timeframe"][]
          updated_at?: string
        }
        Update: {
          allowed_regimes?: Database["public"]["Enums"]["regime_type"][]
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          rules?: NonNullable<Json>
          status?: Database["public"]["Enums"]["engine_status"]
          status_reason?: string | null
          status_updated_at?: string
          strategy_id?: string | null
          timeframes?: Database["public"]["Enums"]["timeframe"][]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "setups_strategy_id_fkey"
            columns: ["strategy_id"]
            isOneToOne: false
            referencedRelation: "strategies"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_factors: {
        Row: {
          detail: string | null
          id: number
          kind: string
          label: string
          signal_id: string
        }
        ComputedFields: never
        Insert: {
          detail?: string | null
          id?: number
          kind: string
          label: string
          signal_id: string
        }
        Update: {
          detail?: string | null
          id?: number
          kind?: string
          label?: string
          signal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_factors_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_scores: {
        Row: {
          factor: string
          id: number
          score: number
          signal_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          factor: string
          id?: number
          score: number
          signal_id: string
          weight?: number
        }
        Update: {
          factor?: string
          id?: number
          score?: number
          signal_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "signal_scores_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      signals: {
        Row: {
          analysis_mode: string
          analysis_run_id: string | null
          asset_id: string
          classification: string
          confidence: number
          confidence_grade: string | null
          created_at: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          estimated_probability: number | null
          expected_value: number | null
          explanation: NonNullable<Json>
          gate_reasons: string[]
          generated_at: string
          id: string
          indicators_snapshot: NonNullable<Json>
          params_snapshot: NonNullable<Json>
          price: number
          protection_score: number | null
          regime: Database["public"]["Enums"]["regime_type"] | null
          risk_engine_decision: Database["public"]["Enums"]["gate_decision"]
          risk_gate_decision: Database["public"]["Enums"]["gate_decision"]
          risk_reward: number | null
          sample_size: number
          score: number
          setup_id: string | null
          stop_price: number | null
          strategy_version_id: string | null
          target_price: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          verdict: string | null
        }
        ComputedFields: never
        Insert: {
          analysis_mode?: string
          analysis_run_id?: string | null
          asset_id: string
          classification: string
          confidence?: number
          confidence_grade?: string | null
          created_at?: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          estimated_probability?: number | null
          expected_value?: number | null
          explanation?: NonNullable<Json>
          gate_reasons?: string[]
          generated_at?: string
          id?: string
          indicators_snapshot?: NonNullable<Json>
          params_snapshot?: NonNullable<Json>
          price: number
          protection_score?: number | null
          regime?: Database["public"]["Enums"]["regime_type"] | null
          risk_engine_decision?: Database["public"]["Enums"]["gate_decision"]
          risk_gate_decision?: Database["public"]["Enums"]["gate_decision"]
          risk_reward?: number | null
          sample_size?: number
          score: number
          setup_id?: string | null
          stop_price?: number | null
          strategy_version_id?: string | null
          target_price?: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          verdict?: string | null
        }
        Update: {
          analysis_mode?: string
          analysis_run_id?: string | null
          asset_id?: string
          classification?: string
          confidence?: number
          confidence_grade?: string | null
          created_at?: string
          direction?: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          estimated_probability?: number | null
          expected_value?: number | null
          explanation?: NonNullable<Json>
          gate_reasons?: string[]
          generated_at?: string
          id?: string
          indicators_snapshot?: NonNullable<Json>
          params_snapshot?: NonNullable<Json>
          price?: number
          protection_score?: number | null
          regime?: Database["public"]["Enums"]["regime_type"] | null
          risk_engine_decision?: Database["public"]["Enums"]["gate_decision"]
          risk_gate_decision?: Database["public"]["Enums"]["gate_decision"]
          risk_reward?: number | null
          sample_size?: number
          score?: number
          setup_id?: string | null
          stop_price?: number | null
          strategy_version_id?: string | null
          target_price?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
          verdict?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signals_analysis_run_fk"
            columns: ["analysis_run_id"]
            isOneToOne: false
            referencedRelation: "analysis_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signals_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signals_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signals_strategy_version_id_fkey"
            columns: ["strategy_version_id"]
            isOneToOne: false
            referencedRelation: "strategy_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      strategies: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          status: Database["public"]["Enums"]["engine_status"]
          status_reason: string | null
          status_updated_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          status?: Database["public"]["Enums"]["engine_status"]
          status_reason?: string | null
          status_updated_at?: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          status?: Database["public"]["Enums"]["engine_status"]
          status_reason?: string | null
          status_updated_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      strategy_suspensions: {
        Row: {
          created_at: string
          id: string
          metrics: NonNullable<Json>
          new_status: Database["public"]["Enums"]["engine_status"]
          previous_status: Database["public"]["Enums"]["engine_status"] | null
          reason: string
          resolved_at: string | null
          setup_id: string | null
          strategy_id: string | null
          triggered_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          metrics?: NonNullable<Json>
          new_status: Database["public"]["Enums"]["engine_status"]
          previous_status?: Database["public"]["Enums"]["engine_status"] | null
          reason: string
          resolved_at?: string | null
          setup_id?: string | null
          strategy_id?: string | null
          triggered_by?: string
        }
        Update: {
          created_at?: string
          id?: string
          metrics?: NonNullable<Json>
          new_status?: Database["public"]["Enums"]["engine_status"]
          previous_status?: Database["public"]["Enums"]["engine_status"] | null
          reason?: string
          resolved_at?: string | null
          setup_id?: string | null
          strategy_id?: string | null
          triggered_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "strategy_suspensions_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "strategy_suspensions_strategy_id_fkey"
            columns: ["strategy_id"]
            isOneToOne: false
            referencedRelation: "strategies"
            referencedColumns: ["id"]
          },
        ]
      }
      strategy_versions: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          notes: string | null
          rules: NonNullable<Json>
          strategy_id: string
          version: string
          weights: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          rules?: NonNullable<Json>
          strategy_id: string
          version: string
          weights?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          rules?: NonNullable<Json>
          strategy_id?: string
          version?: string
          weights?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "strategy_versions_strategy_id_fkey"
            columns: ["strategy_id"]
            isOneToOne: false
            referencedRelation: "strategies"
            referencedColumns: ["id"]
          },
        ]
      }
      system_logs: {
        Row: {
          context: NonNullable<Json>
          created_at: string
          duration_ms: number | null
          id: number
          level: Database["public"]["Enums"]["log_level"]
          message: string
          source: string
        }
        ComputedFields: never
        Insert: {
          context?: NonNullable<Json>
          created_at?: string
          duration_ms?: number | null
          id?: number
          level?: Database["public"]["Enums"]["log_level"]
          message: string
          source: string
        }
        Update: {
          context?: NonNullable<Json>
          created_at?: string
          duration_ms?: number | null
          id?: number
          level?: Database["public"]["Enums"]["log_level"]
          message?: string
          source?: string
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          category: string
          description: string | null
          key: string
          label: string | null
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          category?: string
          description?: string | null
          key: string
          label?: string | null
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          category?: string
          description?: string | null
          key?: string
          label?: string | null
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      trade_results: {
        Row: {
          actual_move_pct: number | null
          details: NonNullable<Json>
          evaluated_at: string
          hit_stop: boolean | null
          hit_target: boolean | null
          horizon_minutes: number | null
          id: number
          paper_trade_id: string | null
          signal_id: string | null
          was_correct: boolean | null
        }
        ComputedFields: never
        Insert: {
          actual_move_pct?: number | null
          details?: NonNullable<Json>
          evaluated_at?: string
          hit_stop?: boolean | null
          hit_target?: boolean | null
          horizon_minutes?: number | null
          id?: number
          paper_trade_id?: string | null
          signal_id?: string | null
          was_correct?: boolean | null
        }
        Update: {
          actual_move_pct?: number | null
          details?: NonNullable<Json>
          evaluated_at?: string
          hit_stop?: boolean | null
          hit_target?: boolean | null
          horizon_minutes?: number | null
          id?: number
          paper_trade_id?: string | null
          signal_id?: string | null
          was_correct?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "trade_results_paper_trade_id_fkey"
            columns: ["paper_trade_id"]
            isOneToOne: false
            referencedRelation: "paper_trades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_results_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      us_execution_quotes: {
        Row: {
          ask: number
          asset_id: string
          bid: number
          id: number
          quote_at: string
          received_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          ask: number
          asset_id: string
          bid: number
          id?: never
          quote_at: string
          received_at?: string
          source?: string
        }
        Update: {
          ask?: number
          asset_id?: string
          bid?: number
          id?: never
          quote_at?: string
          received_at?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "us_execution_quotes_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      virtual_portfolio_trades: {
        Row: {
          analysis_run_id: string | null
          asset_id: string
          capital: number
          closed_at: string | null
          confidence_grade: string | null
          created_at: string
          decision_status: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          entry_price: number
          estimated_costs: number | null
          exit_price: number | null
          final_value: number | null
          generated_at: string
          gross_result: number | null
          id: string
          net_result: number | null
          opportunity_score: number | null
          outcome: string | null
          outcome_id: string | null
          portfolio_key: string
          protection_score: number | null
          quantity: number
          rank_in_asset: number
          rank_in_cycle: number
          ranking_details: NonNullable<Json>
          ranking_score: number
          rejected_candidate_id: string | null
          result_r: number | null
          risk_reward: number | null
          sample_size: number
          selected_at: string
          setup_id: string | null
          signal_id: string | null
          source_type: string
          status: Database["public"]["Enums"]["trade_status"]
          stop_price: number | null
          target_price: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analysis_run_id?: string | null
          asset_id: string
          capital?: number
          closed_at?: string | null
          confidence_grade?: string | null
          created_at?: string
          decision_status: string
          direction: Database["public"]["Enums"]["trade_direction"]
          engine_version: string
          entry_price: number
          estimated_costs?: number | null
          exit_price?: number | null
          final_value?: number | null
          generated_at: string
          gross_result?: number | null
          id?: string
          net_result?: number | null
          opportunity_score?: number | null
          outcome?: string | null
          outcome_id?: string | null
          portfolio_key: string
          protection_score?: number | null
          quantity: number
          rank_in_asset?: number
          rank_in_cycle: number
          ranking_details?: NonNullable<Json>
          ranking_score: number
          rejected_candidate_id?: string | null
          result_r?: number | null
          risk_reward?: number | null
          sample_size?: number
          selected_at?: string
          setup_id?: string | null
          signal_id?: string | null
          source_type: string
          status?: Database["public"]["Enums"]["trade_status"]
          stop_price?: number | null
          target_price?: number | null
          timeframe: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Update: {
          analysis_run_id?: string | null
          asset_id?: string
          capital?: number
          closed_at?: string | null
          confidence_grade?: string | null
          created_at?: string
          decision_status?: string
          direction?: Database["public"]["Enums"]["trade_direction"]
          engine_version?: string
          entry_price?: number
          estimated_costs?: number | null
          exit_price?: number | null
          final_value?: number | null
          generated_at?: string
          gross_result?: number | null
          id?: string
          net_result?: number | null
          opportunity_score?: number | null
          outcome?: string | null
          outcome_id?: string | null
          portfolio_key?: string
          protection_score?: number | null
          quantity?: number
          rank_in_asset?: number
          rank_in_cycle?: number
          ranking_details?: NonNullable<Json>
          ranking_score?: number
          rejected_candidate_id?: string | null
          result_r?: number | null
          risk_reward?: number | null
          sample_size?: number
          selected_at?: string
          setup_id?: string | null
          signal_id?: string | null
          source_type?: string
          status?: Database["public"]["Enums"]["trade_status"]
          stop_price?: number | null
          target_price?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "virtual_portfolio_trades_analysis_run_id_fkey"
            columns: ["analysis_run_id"]
            isOneToOne: false
            referencedRelation: "analysis_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "virtual_portfolio_trades_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "virtual_portfolio_trades_outcome_id_fkey"
            columns: ["outcome_id"]
            isOneToOne: false
            referencedRelation: "candidate_outcomes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "virtual_portfolio_trades_outcome_id_fkey"
            columns: ["outcome_id"]
            isOneToOne: false
            referencedRelation: "v_candidate_outcomes_canonical"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "virtual_portfolio_trades_rejected_candidate_id_fkey"
            columns: ["rejected_candidate_id"]
            isOneToOne: false
            referencedRelation: "rejected_candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "virtual_portfolio_trades_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "virtual_portfolio_trades_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      wf_runs: {
        Row: {
          cost_model: Json | null
          created_at: string
          data_segments: Json | null
          embargo_bars: number
          engine_version: string
          id: string
          label: string
          market: string
          n_min_window: number
          params: Json | null
          range_end: string
          range_start: string
          replay_version: string
          scheme: string
          source_backtest_run_ids: string[]
          step_months: number
          test_len_months: number
          timeframe: Database["public"]["Enums"]["timeframe"]
          warmup_bars: number
        }
        ComputedFields: never
        Insert: {
          cost_model?: Json | null
          created_at?: string
          data_segments?: Json | null
          embargo_bars?: number
          engine_version: string
          id?: string
          label: string
          market: string
          n_min_window?: number
          params?: Json | null
          range_end: string
          range_start: string
          replay_version: string
          scheme: string
          source_backtest_run_ids?: string[]
          step_months: number
          test_len_months: number
          timeframe: Database["public"]["Enums"]["timeframe"]
          warmup_bars?: number
        }
        Update: {
          cost_model?: Json | null
          created_at?: string
          data_segments?: Json | null
          embargo_bars?: number
          engine_version?: string
          id?: string
          label?: string
          market?: string
          n_min_window?: number
          params?: Json | null
          range_end?: string
          range_start?: string
          replay_version?: string
          scheme?: string
          source_backtest_run_ids?: string[]
          step_months?: number
          test_len_months?: number
          timeframe?: Database["public"]["Enums"]["timeframe"]
          warmup_bars?: number
        }
        Relationships: []
      }
    }
    Views: {
      v_candidate_outcomes_canonical: {
        Row: {
          analysis_mode: string | null
          asset_id: string | null
          backtest_run_id: string | null
          bars_to_outcome: number | null
          bars_tracked: number | null
          confidence_grade: string | null
          created_at: string | null
          decision_created_at: string | null
          decision_status: string | null
          details: Json | null
          direction: Database["public"]["Enums"]["trade_direction"] | null
          engine_version: string | null
          entry_price: number | null
          episode_id: string | null
          episode_role: string | null
          episode_seq: number | null
          evaluated_at: string | null
          exit_price: number | null
          exit_ts: string | null
          first_hit: string | null
          gate_decision: string | null
          generated_at: string | null
          id: string | null
          is_shadow: boolean | null
          mae: number | null
          mae_r: number | null
          max_bars: number | null
          mfe: number | null
          mfe_r: number | null
          minutes_to_outcome: number | null
          observation_started_at: string | null
          opportunity_score: number | null
          outcome: string | null
          protection_score: number | null
          regime: Database["public"]["Enums"]["regime_type"] | null
          rejected_candidate_id: string | null
          result_r: number | null
          returns_by_horizon: Json | null
          risk_per_unit: number | null
          sample_cohort: string | null
          sample_size: number | null
          setup_id: string | null
          signal_candle_at: string | null
          signal_id: string | null
          source: string | null
          status: string | null
          stop_price: number | null
          target_price: number | null
          timeframe: Database["public"]["Enums"]["timeframe"] | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "candidate_outcomes_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_backtest_run_id_fkey"
            columns: ["backtest_run_id"]
            isOneToOne: false
            referencedRelation: "backtest_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_episode_id_fkey"
            columns: ["episode_id"]
            isOneToOne: false
            referencedRelation: "opportunity_episodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_rejected_candidate_id_fkey"
            columns: ["rejected_candidate_id"]
            isOneToOne: false
            referencedRelation: "rejected_candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_outcomes_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      v_data_quality_latest: {
        Row: {
          acknowledged: boolean | null
          as_of_date: string | null
          asset_id: string | null
          check_code: string | null
          checked_at: string | null
          id: string | null
          market: string | null
          message: string | null
          metric: number | null
          n_affected: number | null
          rules_version: string | null
          run_id: string | null
          sample: Json | null
          severity: string | null
          symbol: string | null
          threshold: number | null
          timeframe: string | null
          trigger: string | null
        }
        ComputedFields: never
        Insert: {
          acknowledged?: boolean | null
          as_of_date?: string | null
          asset_id?: string | null
          check_code?: string | null
          checked_at?: string | null
          id?: string | null
          market?: string | null
          message?: string | null
          metric?: number | null
          n_affected?: number | null
          rules_version?: string | null
          run_id?: string | null
          sample?: Json | null
          severity?: string | null
          symbol?: string | null
          threshold?: number | null
          timeframe?: string | null
          trigger?: string | null
        }
        Update: {
          acknowledged?: boolean | null
          as_of_date?: string | null
          asset_id?: string | null
          check_code?: string | null
          checked_at?: string | null
          id?: string | null
          market?: string | null
          message?: string | null
          metric?: number | null
          n_affected?: number | null
          rules_version?: string | null
          run_id?: string | null
          sample?: Json | null
          severity?: string | null
          symbol?: string | null
          threshold?: number | null
          timeframe?: string | null
          trigger?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "data_quality_checks_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      v_dq_sessions: {
        Row: {
          day: string | null
          market: string | null
          n_assets: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_research_forward_episodes: {
        Row: {
          bars_held: number | null
          entry_price: number | null
          entry_ts: string | null
          episode_role: string | null
          exit_price: number | null
          exit_reason: string | null
          exit_signal_ts: string | null
          exit_ts: string | null
          gross_pct: number | null
          net_base_pct: number | null
          net_stress_pct: number | null
          overlaps_other_symbol: boolean | null
          setup_code: string | null
          signal_close: number | null
          signal_ts: string | null
          status: string | null
          symbol: string | null
          timeframe: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "research_forward_events_setup_code_fkey"
            columns: ["setup_code"]
            isOneToOne: false
            referencedRelation: "research_setups"
            referencedColumns: ["code"]
          },
        ]
      }
      v_setup_maturity: {
        Row: {
          engine_version: string | null
          fwd_net_ci_hi_pct: number | null
          fwd_net_ci_lo_pct: number | null
          fwd_net_mean_pct: number | null
          gate_flags: string[] | null
          hist_net_ci_hi_pct: number | null
          hist_net_ci_lo_pct: number | null
          hist_net_mean_pct: number | null
          hist_source: string | null
          hist_stress_ci_hi_pct: number | null
          hist_stress_ci_lo_pct: number | null
          hist_stress_mean_pct: number | null
          market: string | null
          n_cost_mismatch: number | null
          n_fwd: number | null
          n_hist: number | null
          setup_code: string | null
          setup_id: string | null
          stage_final: string | null
          stage_historical: string | null
          timeframe: string | null
          wf_pct_windows_pos: number | null
          wf_run_id: string | null
          wf_windows: number | null
          wf_windows_pos: number | null
          wf_windows_pos_stress: number | null
          wf_windows_valid: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_setup_maturity_latest: {
        Row: {
          as_of_date: string | null
          computed_at: string | null
          dq_blocked: boolean | null
          dq_flags: string[] | null
          engine_version: string | null
          fwd_net_ci_hi_pct: number | null
          fwd_net_ci_lo_pct: number | null
          fwd_net_mean_pct: number | null
          gate_flags: string[] | null
          hist_net_ci_hi_pct: number | null
          hist_net_ci_lo_pct: number | null
          hist_net_mean_pct: number | null
          hist_source: string | null
          hist_stress_ci_hi_pct: number | null
          hist_stress_ci_lo_pct: number | null
          hist_stress_mean_pct: number | null
          id: string | null
          market: string | null
          multiple_testing_note: string | null
          n_fwd: number | null
          n_hist: number | null
          reason: string | null
          rules_version: string | null
          run_id: string | null
          setup_code: string | null
          setup_id: string | null
          stage: string | null
          stage_before_dq: string | null
          stage_historical: string | null
          timeframe: string | null
          trigger: string | null
          wf_pct_windows_pos: number | null
          wf_run_id: string | null
          wf_windows: number | null
          wf_windows_pos: number | null
          wf_windows_pos_stress: number | null
          wf_windows_valid: number | null
        }
        ComputedFields: never
        Insert: {
          as_of_date?: string | null
          computed_at?: string | null
          dq_blocked?: boolean | null
          dq_flags?: string[] | null
          engine_version?: string | null
          fwd_net_ci_hi_pct?: number | null
          fwd_net_ci_lo_pct?: number | null
          fwd_net_mean_pct?: number | null
          gate_flags?: string[] | null
          hist_net_ci_hi_pct?: number | null
          hist_net_ci_lo_pct?: number | null
          hist_net_mean_pct?: number | null
          hist_source?: string | null
          hist_stress_ci_hi_pct?: number | null
          hist_stress_ci_lo_pct?: number | null
          hist_stress_mean_pct?: number | null
          id?: string | null
          market?: string | null
          multiple_testing_note?: string | null
          n_fwd?: number | null
          n_hist?: number | null
          reason?: string | null
          rules_version?: string | null
          run_id?: string | null
          setup_code?: string | null
          setup_id?: string | null
          stage?: string | null
          stage_before_dq?: string | null
          stage_historical?: string | null
          timeframe?: string | null
          trigger?: string | null
          wf_pct_windows_pos?: number | null
          wf_run_id?: string | null
          wf_windows?: number | null
          wf_windows_pos?: number | null
          wf_windows_pos_stress?: number | null
          wf_windows_valid?: number | null
        }
        Update: {
          as_of_date?: string | null
          computed_at?: string | null
          dq_blocked?: boolean | null
          dq_flags?: string[] | null
          engine_version?: string | null
          fwd_net_ci_hi_pct?: number | null
          fwd_net_ci_lo_pct?: number | null
          fwd_net_mean_pct?: number | null
          gate_flags?: string[] | null
          hist_net_ci_hi_pct?: number | null
          hist_net_ci_lo_pct?: number | null
          hist_net_mean_pct?: number | null
          hist_source?: string | null
          hist_stress_ci_hi_pct?: number | null
          hist_stress_ci_lo_pct?: number | null
          hist_stress_mean_pct?: number | null
          id?: string | null
          market?: string | null
          multiple_testing_note?: string | null
          n_fwd?: number | null
          n_hist?: number | null
          reason?: string | null
          rules_version?: string | null
          run_id?: string | null
          setup_code?: string | null
          setup_id?: string | null
          stage?: string | null
          stage_before_dq?: string | null
          stage_historical?: string | null
          timeframe?: string | null
          trigger?: string | null
          wf_pct_windows_pos?: number | null
          wf_run_id?: string | null
          wf_windows?: number | null
          wf_windows_pos?: number | null
          wf_windows_pos_stress?: number | null
          wf_windows_valid?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "setup_maturity_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
      v_setup_usage_tier_latest: {
        Row: {
          as_of_date: string | null
          computed_at: string | null
          engine_version: string | null
          fwd_progress: number | null
          fwd_required: number | null
          holdout_method_version: string | null
          holdout_pass: boolean | null
          id: string | null
          market: string | null
          maturity_id: string | null
          maturity_run_id: string | null
          posterior_lo_pct: number | null
          posterior_mean_pct: number | null
          reason: string | null
          rules_version: string | null
          setup_code: string | null
          setup_id: string | null
          timeframe: string | null
          usage_tier: string | null
        }
        ComputedFields: never
        Insert: {
          as_of_date?: string | null
          computed_at?: string | null
          engine_version?: string | null
          fwd_progress?: number | null
          fwd_required?: number | null
          holdout_method_version?: string | null
          holdout_pass?: boolean | null
          id?: string | null
          market?: string | null
          maturity_id?: string | null
          maturity_run_id?: string | null
          posterior_lo_pct?: number | null
          posterior_mean_pct?: number | null
          reason?: string | null
          rules_version?: string | null
          setup_code?: string | null
          setup_id?: string | null
          timeframe?: string | null
          usage_tier?: string | null
        }
        Update: {
          as_of_date?: string | null
          computed_at?: string | null
          engine_version?: string | null
          fwd_progress?: number | null
          fwd_required?: number | null
          holdout_method_version?: string | null
          holdout_pass?: boolean | null
          id?: string | null
          market?: string | null
          maturity_id?: string | null
          maturity_run_id?: string | null
          posterior_lo_pct?: number | null
          posterior_mean_pct?: number | null
          reason?: string | null
          rules_version?: string | null
          setup_code?: string | null
          setup_id?: string | null
          timeframe?: string | null
          usage_tier?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "setup_usage_tiers_maturity_id_fkey"
            columns: ["maturity_id"]
            isOneToOne: false
            referencedRelation: "setup_maturity"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_usage_tiers_maturity_id_fkey"
            columns: ["maturity_id"]
            isOneToOne: false
            referencedRelation: "v_setup_maturity_latest"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_usage_tiers_setup_id_fkey"
            columns: ["setup_id"]
            isOneToOne: false
            referencedRelation: "setups"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      call_cron_endpoint: { Args: { _path: string }; Returns: number }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      refresh_asset_data_status_gaps: {
        Args: {
          p_asset_id: string
          p_timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Returns: Json
      }
      refresh_data_quality: { Args: { p_trigger?: string }; Returns: Json }
      refresh_setup_maturity: { Args: { p_trigger?: string }; Returns: Json }
      scan_stored_series_gaps: {
        Args: {
          p_asset_id: string
          p_timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "analyst" | "user"
      engine_status:
        | "normal"
        | "attention"
        | "degrading"
        | "suspended"
        | "insufficient_data"
      gate_decision: "approved" | "blocked" | "review"
      log_level: "debug" | "info" | "warn" | "error"
      regime_type:
        | "strong_uptrend"
        | "moderate_uptrend"
        | "strong_downtrend"
        | "moderate_downtrend"
        | "sideways"
        | "low_volatility"
        | "high_volatility"
        | "extreme_volatility"
        | "possible_reversal"
        | "undefined"
      timeframe: "5m" | "15m" | "1h" | "4h" | "1d" | "1m"
      trade_direction: "long" | "short" | "none"
      trade_status: "open" | "closed" | "cancelled"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "analyst", "user"],
      engine_status: [
        "normal",
        "attention",
        "degrading",
        "suspended",
        "insufficient_data",
      ],
      gate_decision: ["approved", "blocked", "review"],
      log_level: ["debug", "info", "warn", "error"],
      regime_type: [
        "strong_uptrend",
        "moderate_uptrend",
        "strong_downtrend",
        "moderate_downtrend",
        "sideways",
        "low_volatility",
        "high_volatility",
        "extreme_volatility",
        "possible_reversal",
        "undefined",
      ],
      timeframe: ["5m", "15m", "1h", "4h", "1d", "1m"],
      trade_direction: ["long", "short", "none"],
      trade_status: ["open", "closed", "cancelled"],
    },
  },
} as const
