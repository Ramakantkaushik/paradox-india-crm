// Generated from the live schema. Do not edit by hand.
// Regenerate with: npm run db:types

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      activities: {
        Row: {
          actor: string | null
          at: string
          body: string | null
          business_id: number
          channel: Database["public"]["Enums"]["outreach_channel"] | null
          direction: string
          id: number
          kind: Database["public"]["Enums"]["activity_kind"]
          meta: Json
          outcome: Database["public"]["Enums"]["call_outcome"] | null
        }
        Insert: {
          actor?: string | null
          at?: string
          body?: string | null
          business_id: number
          channel?: Database["public"]["Enums"]["outreach_channel"] | null
          direction?: string
          id?: number
          kind: Database["public"]["Enums"]["activity_kind"]
          meta?: Json
          outcome?: Database["public"]["Enums"]["call_outcome"] | null
        }
        Update: {
          actor?: string | null
          at?: string
          body?: string | null
          business_id?: number
          channel?: Database["public"]["Enums"]["outreach_channel"] | null
          direction?: string
          id?: number
          kind?: Database["public"]["Enums"]["activity_kind"]
          meta?: Json
          outcome?: Database["public"]["Enums"]["call_outcome"] | null
        }
        Relationships: [
          {
            foreignKeyName: "activities_actor_fkey"
            columns: ["actor"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      agents: {
        Row: {
          avatar_url: string | null
          created_at: string
          daily_call_target: number
          email: string
          full_name: string
          id: string
          is_active: boolean
          role: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          daily_call_target?: number
          email: string
          full_name: string
          id: string
          is_active?: boolean
          role?: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          daily_call_target?: number
          email?: string
          full_name?: string
          id?: string
          is_active?: boolean
          role?: string
          updated_at?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      audits: {
        Row: {
          audited_at: string | null
          audits_seen: number
          business_id: number
          cms_version: string | null
          critical: number | null
          criticality: string | null
          css_files: number | null
          domain: string | null
          error: string | null
          final_url: string | null
          high: number | null
          https: boolean | null
          images: number | null
          issue_count: number | null
          js_files: number | null
          low: number | null
          medium: number | null
          missing_meta: boolean | null
          missing_security_headers: number | null
          missing_title: boolean | null
          no_h1: boolean | null
          no_schema: boolean | null
          no_viewport: boolean | null
          pages_crawled: number | null
          score: number | null
          status: string | null
          tech: string | null
          top_issues: string | null
          total_html_bytes: number | null
        }
        Insert: {
          audited_at?: string | null
          audits_seen?: number
          business_id: number
          cms_version?: string | null
          critical?: number | null
          criticality?: string | null
          css_files?: number | null
          domain?: string | null
          error?: string | null
          final_url?: string | null
          high?: number | null
          https?: boolean | null
          images?: number | null
          issue_count?: number | null
          js_files?: number | null
          low?: number | null
          medium?: number | null
          missing_meta?: boolean | null
          missing_security_headers?: number | null
          missing_title?: boolean | null
          no_h1?: boolean | null
          no_schema?: boolean | null
          no_viewport?: boolean | null
          pages_crawled?: number | null
          score?: number | null
          status?: string | null
          tech?: string | null
          top_issues?: string | null
          total_html_bytes?: number | null
        }
        Update: {
          audited_at?: string | null
          audits_seen?: number
          business_id?: number
          cms_version?: string | null
          critical?: number | null
          criticality?: string | null
          css_files?: number | null
          domain?: string | null
          error?: string | null
          final_url?: string | null
          high?: number | null
          https?: boolean | null
          images?: number | null
          issue_count?: number | null
          js_files?: number | null
          low?: number | null
          medium?: number | null
          missing_meta?: boolean | null
          missing_security_headers?: number | null
          missing_title?: boolean | null
          no_h1?: boolean | null
          no_schema?: boolean | null
          no_viewport?: boolean | null
          pages_crawled?: number | null
          score?: number | null
          status?: string | null
          tech?: string | null
          top_issues?: string | null
          total_html_bytes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "audits_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audits_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      businesses: {
        Row: {
          address: string | null
          category: string | null
          chain_size: number
          channel_count: number
          channel_mask: number
          city: string | null
          city_raw: string | null
          created_at: string | null
          dedup_key: string
          domain: string | null
          email: string | null
          email_all: string[]
          email_source: string | null
          facebook: string | null
          family: string | null
          has_email: boolean | null
          has_facebook: boolean | null
          has_instagram: boolean | null
          has_linkedin: boolean | null
          has_maps: boolean | null
          has_phone: boolean | null
          has_report: boolean
          has_twitter: boolean | null
          has_website: boolean
          has_whatsapp: boolean | null
          id: number
          instagram: string | null
          is_builder_site: boolean
          linkedin: string | null
          locality: string | null
          maps_url: string | null
          name: string | null
          name_norm: string | null
          phone: string | null
          phone_all: string[]
          phone_kind: Database["public"]["Enums"]["phone_kind"]
          phone_raw: string | null
          rating: number | null
          reviews: number | null
          source: string | null
          state: string | null
          twitter: string | null
          updated_at: string | null
          website: string | null
          whatsapp: string | null
          whatsapp_url: string | null
        }
        Insert: {
          address?: string | null
          category?: string | null
          chain_size?: number
          channel_count?: number
          channel_mask?: number
          city?: string | null
          city_raw?: string | null
          created_at?: string | null
          dedup_key: string
          domain?: string | null
          email?: string | null
          email_all?: string[]
          email_source?: string | null
          facebook?: string | null
          family?: string | null
          has_email?: boolean | null
          has_facebook?: boolean | null
          has_instagram?: boolean | null
          has_linkedin?: boolean | null
          has_maps?: boolean | null
          has_phone?: boolean | null
          has_report?: boolean
          has_twitter?: boolean | null
          has_website?: boolean
          has_whatsapp?: boolean | null
          id: number
          instagram?: string | null
          is_builder_site?: boolean
          linkedin?: string | null
          locality?: string | null
          maps_url?: string | null
          name?: string | null
          name_norm?: string | null
          phone?: string | null
          phone_all?: string[]
          phone_kind?: Database["public"]["Enums"]["phone_kind"]
          phone_raw?: string | null
          rating?: number | null
          reviews?: number | null
          source?: string | null
          state?: string | null
          twitter?: string | null
          updated_at?: string | null
          website?: string | null
          whatsapp?: string | null
          whatsapp_url?: string | null
        }
        Update: {
          address?: string | null
          category?: string | null
          chain_size?: number
          channel_count?: number
          channel_mask?: number
          city?: string | null
          city_raw?: string | null
          created_at?: string | null
          dedup_key?: string
          domain?: string | null
          email?: string | null
          email_all?: string[]
          email_source?: string | null
          facebook?: string | null
          family?: string | null
          has_email?: boolean | null
          has_facebook?: boolean | null
          has_instagram?: boolean | null
          has_linkedin?: boolean | null
          has_maps?: boolean | null
          has_phone?: boolean | null
          has_report?: boolean
          has_twitter?: boolean | null
          has_website?: boolean
          has_whatsapp?: boolean | null
          id?: number
          instagram?: string | null
          is_builder_site?: boolean
          linkedin?: string | null
          locality?: string | null
          maps_url?: string | null
          name?: string | null
          name_norm?: string | null
          phone?: string | null
          phone_all?: string[]
          phone_kind?: Database["public"]["Enums"]["phone_kind"]
          phone_raw?: string | null
          rating?: number | null
          reviews?: number | null
          source?: string | null
          state?: string | null
          twitter?: string | null
          updated_at?: string | null
          website?: string | null
          whatsapp?: string | null
          whatsapp_url?: string | null
        }
        Relationships: []
      }
      call_queue: {
        Row: {
          assigned_to: string | null
          business_id: number
          capability_score: number | null
          created_at: string
          critical_gaps: number | null
          day: number
          done: boolean
          done_at: string | null
          id: number
          phone: string | null
          position: number | null
          talking_point: string | null
        }
        Insert: {
          assigned_to?: string | null
          business_id: number
          capability_score?: number | null
          created_at?: string
          critical_gaps?: number | null
          day: number
          done?: boolean
          done_at?: string | null
          id?: number
          phone?: string | null
          position?: number | null
          talking_point?: string | null
        }
        Update: {
          assigned_to?: string | null
          business_id?: number
          capability_score?: number | null
          created_at?: string
          critical_gaps?: number | null
          day?: number
          done?: boolean
          done_at?: string | null
          id?: number
          phone?: string | null
          position?: number | null
          talking_point?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "call_queue_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_queue_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_queue_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      call_sheet: {
        Row: {
          business_id: number
          critical: number | null
          has_report: boolean
          issues: number | null
          opener: string | null
          point_1: string | null
          point_2: string | null
          point_3: string | null
          report_file: string | null
          reviews: number | null
          score: number | null
          site_note: string | null
          site_verdict: Database["public"]["Enums"]["site_verdict"] | null
          total_findings: number | null
        }
        Insert: {
          business_id: number
          critical?: number | null
          has_report?: boolean
          issues?: number | null
          opener?: string | null
          point_1?: string | null
          point_2?: string | null
          point_3?: string | null
          report_file?: string | null
          reviews?: number | null
          score?: number | null
          site_note?: string | null
          site_verdict?: Database["public"]["Enums"]["site_verdict"] | null
          total_findings?: number | null
        }
        Update: {
          business_id?: number
          critical?: number | null
          has_report?: boolean
          issues?: number | null
          opener?: string | null
          point_1?: string | null
          point_2?: string | null
          point_3?: string | null
          report_file?: string | null
          reviews?: number | null
          score?: number | null
          site_note?: string | null
          site_verdict?: Database["public"]["Enums"]["site_verdict"] | null
          total_findings?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "call_sheet_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_sheet_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      calls: {
        Row: {
          agent_id: string | null
          agent_number: string | null
          answered_at: string | null
          business_id: number | null
          duration_seconds: number
          ended_at: string | null
          error_code: string | null
          error_message: string | null
          from_number: string | null
          id: number
          mode: string
          notes: string | null
          outcome: Database["public"]["Enums"]["call_outcome"] | null
          price: number | null
          price_unit: string | null
          queue_day: number | null
          record: boolean
          recording_sid: string | null
          recording_url: string | null
          started_at: string
          status: string
          to_number: string
          twilio_call_sid: string | null
          updated_at: string
        }
        Insert: {
          agent_id?: string | null
          agent_number?: string | null
          answered_at?: string | null
          business_id?: number | null
          duration_seconds?: number
          ended_at?: string | null
          error_code?: string | null
          error_message?: string | null
          from_number?: string | null
          id?: number
          mode?: string
          notes?: string | null
          outcome?: Database["public"]["Enums"]["call_outcome"] | null
          price?: number | null
          price_unit?: string | null
          queue_day?: number | null
          record?: boolean
          recording_sid?: string | null
          recording_url?: string | null
          started_at?: string
          status?: string
          to_number: string
          twilio_call_sid?: string | null
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          agent_number?: string | null
          answered_at?: string | null
          business_id?: number | null
          duration_seconds?: number
          ended_at?: string | null
          error_code?: string | null
          error_message?: string | null
          from_number?: string | null
          id?: number
          mode?: string
          notes?: string | null
          outcome?: Database["public"]["Enums"]["call_outcome"] | null
          price?: number | null
          price_unit?: string | null
          queue_day?: number | null
          record?: boolean
          recording_sid?: string | null
          recording_url?: string | null
          started_at?: string
          status?: string
          to_number?: string
          twilio_call_sid?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "calls_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      deals: {
        Row: {
          amount: number | null
          business_id: number
          created_at: string
          currency: string
          expected_close: string | null
          id: number
          lost_reason: string | null
          owner: string | null
          package: string | null
          stage: Database["public"]["Enums"]["deal_stage"]
          updated_at: string
          won_at: string | null
        }
        Insert: {
          amount?: number | null
          business_id: number
          created_at?: string
          currency?: string
          expected_close?: string | null
          id?: number
          lost_reason?: string | null
          owner?: string | null
          package?: string | null
          stage?: Database["public"]["Enums"]["deal_stage"]
          updated_at?: string
          won_at?: string | null
        }
        Update: {
          amount?: number | null
          business_id?: number
          created_at?: string
          currency?: string
          expected_close?: string | null
          id?: number
          lost_reason?: string | null
          owner?: string | null
          package?: string | null
          stage?: Database["public"]["Enums"]["deal_stage"]
          updated_at?: string
          won_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
          {
            foreignKeyName: "deals_owner_fkey"
            columns: ["owner"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      do_not_call: {
        Row: {
          added_at: string
          added_by: string | null
          business_id: number | null
          business_name: string | null
          id: number
          phone: string | null
          reason: string | null
        }
        Insert: {
          added_at?: string
          added_by?: string | null
          business_id?: number | null
          business_name?: string | null
          id?: number
          phone?: string | null
          reason?: string | null
        }
        Update: {
          added_at?: string
          added_by?: string | null
          business_id?: number | null
          business_name?: string | null
          id?: number
          phone?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "do_not_call_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "do_not_call_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "do_not_call_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      facet_cache: {
        Row: {
          facets: Json
          id: number
          refreshed_at: string
        }
        Insert: {
          facets?: Json
          id?: number
          refreshed_at?: string
        }
        Update: {
          facets?: Json
          id?: number
          refreshed_at?: string
        }
        Relationships: []
      }
      inbound_messages: {
        Row: {
          body: string | null
          business_id: number | null
          channel: Database["public"]["Enums"]["outreach_channel"]
          from_number: string
          handled: boolean
          id: number
          matched: boolean
          message_sid: string | null
          opted_out: boolean
          received_at: string
          to_number: string | null
        }
        Insert: {
          body?: string | null
          business_id?: number | null
          channel?: Database["public"]["Enums"]["outreach_channel"]
          from_number: string
          handled?: boolean
          id?: number
          matched?: boolean
          message_sid?: string | null
          opted_out?: boolean
          received_at?: string
          to_number?: string | null
        }
        Update: {
          body?: string | null
          business_id?: number | null
          channel?: Database["public"]["Enums"]["outreach_channel"]
          from_number?: string
          handled?: boolean
          id?: number
          matched?: boolean
          message_sid?: string | null
          opted_out?: boolean
          received_at?: string
          to_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inbound_messages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_messages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      leads: {
        Row: {
          assigned_to: string | null
          attempts: number
          business_id: number
          created_at: string
          do_not_call: boolean
          last_called_at: string | null
          last_outcome: Database["public"]["Enums"]["call_outcome"] | null
          last_shared_at: string | null
          last_touch_at: string | null
          locked_at: string | null
          locked_by: string | null
          next_action: string | null
          next_action_at: string | null
          notes: string
          priority: number
          report_opened: boolean
          report_viewed_at: string | null
          share_count: number
          snooze_reason: string | null
          snoozed_until: string | null
          status: Database["public"]["Enums"]["lead_status"]
          tags: string[]
          updated_at: string
        }
        Insert: {
          assigned_to?: string | null
          attempts?: number
          business_id: number
          created_at?: string
          do_not_call?: boolean
          last_called_at?: string | null
          last_outcome?: Database["public"]["Enums"]["call_outcome"] | null
          last_shared_at?: string | null
          last_touch_at?: string | null
          locked_at?: string | null
          locked_by?: string | null
          next_action?: string | null
          next_action_at?: string | null
          notes?: string
          priority?: number
          report_opened?: boolean
          report_viewed_at?: string | null
          share_count?: number
          snooze_reason?: string | null
          snoozed_until?: string | null
          status?: Database["public"]["Enums"]["lead_status"]
          tags?: string[]
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          attempts?: number
          business_id?: number
          created_at?: string
          do_not_call?: boolean
          last_called_at?: string | null
          last_outcome?: Database["public"]["Enums"]["call_outcome"] | null
          last_shared_at?: string | null
          last_touch_at?: string | null
          locked_at?: string | null
          locked_by?: string | null
          next_action?: string | null
          next_action_at?: string | null
          notes?: string
          priority?: number
          report_opened?: boolean
          report_viewed_at?: string | null
          share_count?: number
          snooze_reason?: string | null
          snoozed_until?: string | null
          status?: Database["public"]["Enums"]["lead_status"]
          tags?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
          {
            foreignKeyName: "leads_locked_by_fkey"
            columns: ["locked_by"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      meetings: {
        Row: {
          booked_by: string | null
          business_id: number
          call_id: number | null
          created_at: string
          duration_minutes: number
          id: number
          meeting_link: string | null
          notes: string | null
          reminder_sent_at: string | null
          scheduled_at: string
          status: Database["public"]["Enums"]["meeting_status"]
          timezone: string
          topic: string | null
          updated_at: string
        }
        Insert: {
          booked_by?: string | null
          business_id: number
          call_id?: number | null
          created_at?: string
          duration_minutes?: number
          id?: number
          meeting_link?: string | null
          notes?: string | null
          reminder_sent_at?: string | null
          scheduled_at: string
          status?: Database["public"]["Enums"]["meeting_status"]
          timezone?: string
          topic?: string | null
          updated_at?: string
        }
        Update: {
          booked_by?: string | null
          business_id?: number
          call_id?: number | null
          created_at?: string
          duration_minutes?: number
          id?: number
          meeting_link?: string | null
          notes?: string | null
          reminder_sent_at?: string | null
          scheduled_at?: string
          status?: Database["public"]["Enums"]["meeting_status"]
          timezone?: string
          topic?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "meetings_booked_by_fkey"
            columns: ["booked_by"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
          {
            foreignKeyName: "meetings_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "calls"
            referencedColumns: ["id"]
          },
        ]
      }
      outreach_seed: {
        Row: {
          business_id: number
          pitch_hook: string | null
          priority: number | null
          score: number | null
          suggested_package: string | null
          tier: string | null
          top_issues: string | null
        }
        Insert: {
          business_id: number
          pitch_hook?: string | null
          priority?: number | null
          score?: number | null
          suggested_package?: string | null
          tier?: string | null
          top_issues?: string | null
        }
        Update: {
          business_id?: number
          pitch_hook?: string | null
          priority?: number | null
          score?: number | null
          suggested_package?: string | null
          tier?: string | null
          top_issues?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "outreach_seed_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_seed_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      profiles: {
        Row: {
          about: string | null
          built_at: string | null
          business_id: number
          email: string | null
          hours: string | null
          keywords: Json
          logo: string | null
          name: string | null
          phone: string | null
          primary_color: string | null
          services: Json
          socials: Json
          source_url: string | null
          tagline: string | null
          via: string | null
        }
        Insert: {
          about?: string | null
          built_at?: string | null
          business_id: number
          email?: string | null
          hours?: string | null
          keywords?: Json
          logo?: string | null
          name?: string | null
          phone?: string | null
          primary_color?: string | null
          services?: Json
          socials?: Json
          source_url?: string | null
          tagline?: string | null
          via?: string | null
        }
        Update: {
          about?: string | null
          built_at?: string | null
          business_id?: number
          email?: string | null
          hours?: string | null
          keywords?: Json
          logo?: string | null
          name?: string | null
          phone?: string | null
          primary_color?: string | null
          services?: Json
          socials?: Json
          source_url?: string | null
          tagline?: string | null
          via?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      report_shares: {
        Row: {
          business_id: number
          channel: Database["public"]["Enums"]["outreach_channel"]
          created_at: string
          created_by: string | null
          expires_at: string
          first_viewed_at: string | null
          last_viewed_at: string | null
          revoked: boolean
          token: string
          view_count: number
        }
        Insert: {
          business_id: number
          channel?: Database["public"]["Enums"]["outreach_channel"]
          created_at?: string
          created_by?: string | null
          expires_at: string
          first_viewed_at?: string | null
          last_viewed_at?: string | null
          revoked?: boolean
          token: string
          view_count?: number
        }
        Update: {
          business_id?: number
          channel?: Database["public"]["Enums"]["outreach_channel"]
          created_at?: string
          created_by?: string | null
          expires_at?: string
          first_viewed_at?: string | null
          last_viewed_at?: string | null
          revoked?: boolean
          token?: string
          view_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_shares_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_shares_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
          {
            foreignKeyName: "report_shares_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          audit_score: number | null
          band: Database["public"]["Enums"]["capability_band"]
          business_id: number
          capability_score: number | null
          created_at: string
          critical: number | null
          critical_gaps: number | null
          html_bytes: number | null
          issues: number | null
          measured: number | null
          opener: string | null
          pages_read: number | null
          point_1: string | null
          point_2: string | null
          point_3: string | null
          present: number | null
          report_file: string
          reviews: number | null
          site_note: string | null
          site_verdict: Database["public"]["Enums"]["site_verdict"] | null
          storage_path: string | null
          top_gap: string | null
          total_findings: number | null
          total_gaps: number | null
          unmeasurable: number | null
        }
        Insert: {
          audit_score?: number | null
          band?: Database["public"]["Enums"]["capability_band"]
          business_id: number
          capability_score?: number | null
          created_at?: string
          critical?: number | null
          critical_gaps?: number | null
          html_bytes?: number | null
          issues?: number | null
          measured?: number | null
          opener?: string | null
          pages_read?: number | null
          point_1?: string | null
          point_2?: string | null
          point_3?: string | null
          present?: number | null
          report_file: string
          reviews?: number | null
          site_note?: string | null
          site_verdict?: Database["public"]["Enums"]["site_verdict"] | null
          storage_path?: string | null
          top_gap?: string | null
          total_findings?: number | null
          total_gaps?: number | null
          unmeasurable?: number | null
        }
        Update: {
          audit_score?: number | null
          band?: Database["public"]["Enums"]["capability_band"]
          business_id?: number
          capability_score?: number | null
          created_at?: string
          critical?: number | null
          critical_gaps?: number | null
          html_bytes?: number | null
          issues?: number | null
          measured?: number | null
          opener?: string | null
          pages_read?: number | null
          point_1?: string | null
          point_2?: string | null
          point_3?: string | null
          present?: number | null
          report_file?: string
          reviews?: number | null
          site_note?: string | null
          site_verdict?: Database["public"]["Enums"]["site_verdict"] | null
          storage_path?: string | null
          top_gap?: string | null
          total_findings?: number | null
          total_gaps?: number | null
          unmeasurable?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "reports_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      saved_views: {
        Row: {
          created_at: string
          id: number
          is_shared: boolean
          name: string
          owner: string | null
          query: Json
        }
        Insert: {
          created_at?: string
          id?: number
          is_shared?: boolean
          name: string
          owner?: string | null
          query: Json
        }
        Update: {
          created_at?: string
          id?: number
          is_shared?: boolean
          name?: string
          owner?: string | null
          query?: Json
        }
        Relationships: [
          {
            foreignKeyName: "saved_views_owner_fkey"
            columns: ["owner"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
      stats_snapshot: {
        Row: {
          audits_total: number
          businesses_total: number
          candidates_total: number
          crawled_total: number
          email_from_web: number
          id: number
          profiles_total: number
          refreshed_at: string
          reportable_phone: number
          reports_total: number
          weak_sites: number
          with_email: number
          with_instagram: number
          with_landline: number
          with_linkedin: number
          with_mobile: number
          with_phone: number
          with_website: number
          with_whatsapp: number
        }
        Insert: {
          audits_total?: number
          businesses_total?: number
          candidates_total?: number
          crawled_total?: number
          email_from_web?: number
          id?: number
          profiles_total?: number
          refreshed_at?: string
          reportable_phone?: number
          reports_total?: number
          weak_sites?: number
          with_email?: number
          with_instagram?: number
          with_landline?: number
          with_linkedin?: number
          with_mobile?: number
          with_phone?: number
          with_website?: number
          with_whatsapp?: number
        }
        Update: {
          audits_total?: number
          businesses_total?: number
          candidates_total?: number
          crawled_total?: number
          email_from_web?: number
          id?: number
          profiles_total?: number
          refreshed_at?: string
          reportable_phone?: number
          reports_total?: number
          weak_sites?: number
          with_email?: number
          with_instagram?: number
          with_landline?: number
          with_linkedin?: number
          with_mobile?: number
          with_phone?: number
          with_website?: number
          with_whatsapp?: number
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assigned_to: string | null
          business_id: number | null
          created_at: string
          done: boolean
          done_at: string | null
          due_at: string | null
          id: number
          title: string
        }
        Insert: {
          assigned_to?: string | null
          business_id?: number | null
          created_at?: string
          done?: boolean
          done_at?: string | null
          due_at?: string | null
          id?: number
          title: string
        }
        Update: {
          assigned_to?: string | null
          business_id?: number | null
          created_at?: string
          done?: boolean
          done_at?: string | null
          due_at?: string | null
          id?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
      web_facts: {
        Row: {
          business_id: number | null
          crawled_at: string | null
          ctas: number | null
          description: string | null
          domain: string
          emails: string[]
          final_url: string | null
          forms: number | null
          has_schema: boolean | null
          has_viewport: boolean | null
          http_status: number | null
          images: number | null
          matched_count: number
          nav_items: number | null
          pages: number | null
          phones: string[]
          real_inputs: number | null
          rendered: boolean | null
          schema_types: string[]
          server: string | null
          status: string | null
          tech: string | null
          title: string | null
          whatsapp: string | null
          words: number | null
        }
        Insert: {
          business_id?: number | null
          crawled_at?: string | null
          ctas?: number | null
          description?: string | null
          domain: string
          emails?: string[]
          final_url?: string | null
          forms?: number | null
          has_schema?: boolean | null
          has_viewport?: boolean | null
          http_status?: number | null
          images?: number | null
          matched_count?: number
          nav_items?: number | null
          pages?: number | null
          phones?: string[]
          real_inputs?: number | null
          rendered?: boolean | null
          schema_types?: string[]
          server?: string | null
          status?: string | null
          tech?: string | null
          title?: string | null
          whatsapp?: string | null
          words?: number | null
        }
        Update: {
          business_id?: number | null
          crawled_at?: string | null
          ctas?: number | null
          description?: string | null
          domain?: string
          emails?: string[]
          final_url?: string | null
          forms?: number | null
          has_schema?: boolean | null
          has_viewport?: boolean | null
          http_status?: number | null
          images?: number | null
          matched_count?: number
          nav_items?: number | null
          pages?: number | null
          phones?: string[]
          real_inputs?: number | null
          rendered?: boolean | null
          schema_types?: string[]
          server?: string | null
          status?: string | null
          tech?: string | null
          title?: string | null
          whatsapp?: string | null
          words?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "web_facts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "web_facts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "v_lead"
            referencedColumns: ["business_id"]
          },
        ]
      }
    }
    Views: {
      v_dashboard_counts: {
        Row: {
          businesses_total: number | null
          calls_today: number | null
          calls_total: number | null
          candidates_total: number | null
          crawled_total: number | null
          dnc_total: number | null
          email_from_web: number | null
          inbound_optouts: number | null
          inbound_total: number | null
          leads_callback: number | null
          leads_interested: number | null
          leads_snoozed: number | null
          leads_touched: number | null
          leads_won: number | null
          queue_open: number | null
          refreshed_at: string | null
          replies_waiting: number | null
          reportable_phone: number | null
          reports_total: number | null
          revenue_won: number | null
          shares_opened: number | null
          shares_total: number | null
          waking_this_week: number | null
          weak_sites: number | null
          whatsapp_today: number | null
          with_email: number | null
          with_instagram: number | null
          with_linkedin: number | null
          with_mobile: number | null
          with_phone: number | null
          with_website: number | null
          with_whatsapp: number | null
        }
        Insert: {
          businesses_total?: number | null
          calls_today?: never
          calls_total?: never
          candidates_total?: number | null
          crawled_total?: number | null
          dnc_total?: never
          email_from_web?: number | null
          inbound_optouts?: never
          inbound_total?: never
          leads_callback?: never
          leads_interested?: never
          leads_snoozed?: never
          leads_touched?: never
          leads_won?: never
          queue_open?: never
          refreshed_at?: string | null
          replies_waiting?: never
          reportable_phone?: number | null
          reports_total?: number | null
          revenue_won?: never
          shares_opened?: never
          shares_total?: never
          waking_this_week?: never
          weak_sites?: number | null
          whatsapp_today?: never
          with_email?: number | null
          with_instagram?: number | null
          with_linkedin?: number | null
          with_mobile?: number | null
          with_phone?: number | null
          with_website?: number | null
          with_whatsapp?: number | null
        }
        Update: {
          businesses_total?: number | null
          calls_today?: never
          calls_total?: never
          candidates_total?: number | null
          crawled_total?: number | null
          dnc_total?: never
          email_from_web?: number | null
          inbound_optouts?: never
          inbound_total?: never
          leads_callback?: never
          leads_interested?: never
          leads_snoozed?: never
          leads_touched?: never
          leads_won?: never
          queue_open?: never
          refreshed_at?: string | null
          replies_waiting?: never
          reportable_phone?: number | null
          reports_total?: number | null
          revenue_won?: never
          shares_opened?: never
          shares_total?: never
          waking_this_week?: never
          weak_sites?: number | null
          whatsapp_today?: never
          with_email?: number | null
          with_instagram?: number | null
          with_linkedin?: number | null
          with_mobile?: number | null
          with_phone?: number | null
          with_website?: number | null
          with_whatsapp?: number | null
        }
        Relationships: []
      }
      v_lead: {
        Row: {
          address: string | null
          assigned_to: string | null
          attempts: number | null
          audit_critical: number | null
          audit_criticality: string | null
          audit_issues: number | null
          audit_score: number | null
          band: Database["public"]["Enums"]["capability_band"] | null
          business_id: number | null
          capability_score: number | null
          category: string | null
          chain_size: number | null
          channel_count: number | null
          channel_mask: number | null
          city: string | null
          city_raw: string | null
          critical_gaps: number | null
          do_not_call: boolean | null
          domain: string | null
          email: string | null
          email_source: string | null
          facebook: string | null
          family: string | null
          has_email: boolean | null
          has_facebook: boolean | null
          has_instagram: boolean | null
          has_linkedin: boolean | null
          has_maps: boolean | null
          has_phone: boolean | null
          has_report: boolean | null
          has_twitter: boolean | null
          has_website: boolean | null
          has_whatsapp: boolean | null
          https: boolean | null
          instagram: string | null
          is_builder_site: boolean | null
          is_lead: boolean | null
          last_called_at: string | null
          last_outcome: Database["public"]["Enums"]["call_outcome"] | null
          last_shared_at: string | null
          last_touch_at: string | null
          linkedin: string | null
          locality: string | null
          locked_at: string | null
          locked_by: string | null
          maps_url: string | null
          measured: number | null
          missing_security_headers: number | null
          name: string | null
          name_norm: string | null
          never_called: boolean | null
          next_action: string | null
          next_action_at: string | null
          no_h1: boolean | null
          no_schema: boolean | null
          no_viewport: boolean | null
          opener: string | null
          pages_read: number | null
          phone: string | null
          phone_kind: Database["public"]["Enums"]["phone_kind"] | null
          phone_suppressed: boolean | null
          point_1: string | null
          point_2: string | null
          point_3: string | null
          present: number | null
          priority: number | null
          queue_day: number | null
          queue_done: boolean | null
          queue_position: number | null
          rating: number | null
          report_file: string | null
          report_opened: boolean | null
          report_viewed_at: string | null
          reviews: number | null
          seed_priority: number | null
          seed_tier: string | null
          share_count: number | null
          site_note: string | null
          site_verdict: Database["public"]["Enums"]["site_verdict"] | null
          snooze_reason: string | null
          snoozed: boolean | null
          snoozed_until: string | null
          source: string | null
          state: string | null
          status: Database["public"]["Enums"]["lead_status"] | null
          storage_path: string | null
          suggested_package: string | null
          tags: string[] | null
          talking_point: string | null
          top_gap: string | null
          total_findings: number | null
          total_gaps: number | null
          twitter: string | null
          website: string | null
          whatsapp: string | null
          whatsapp_number: string | null
          whatsapp_reachable: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_locked_by_fkey"
            columns: ["locked_by"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      add_note: {
        Args: {
          p_body: string
          p_business_id: number
          p_channel?: Database["public"]["Enums"]["outreach_channel"]
        }
        Returns: number
      }
      call_activity: {
        Args: { p_days?: number }
        Returns: {
          calls: number
          connected: number
          day: string
          interested: number
        }[]
      }
      claim_next_in_queue: { Args: { p_day?: number }; Returns: number }
      dial_precheck: { Args: { p_business_id: number }; Returns: Json }
      ensure_lead: { Args: { p_business_id: number }; Returns: undefined }
      filter_facets: { Args: never; Returns: Json }
      handle_inbound_message: {
        Args: {
          p_body: string
          p_channel?: Database["public"]["Enums"]["outreach_channel"]
          p_from: string
          p_message_sid: string
          p_to: string
        }
        Returns: Json
      }
      is_active_agent: { Args: never; Returns: boolean }
      is_admin: { Args: never; Returns: boolean }
      mark_queue_done: {
        Args: { p_business_id: number; p_day?: number }
        Returns: undefined
      }
      record_share_view: { Args: { p_token: string }; Returns: Json }
      refresh_stats: { Args: never; Returns: Json }
      register_call: {
        Args: {
          p_agent_number: string
          p_business_id: number
          p_call_sid: string
          p_from: string
          p_mode: string
          p_queue_day?: number
          p_record: boolean
          p_to: string
        }
        Returns: number
      }
      register_whatsapp: {
        Args: {
          p_body?: string
          p_business_id: number
          p_days?: number
          p_number: string
          p_token: string
        }
        Returns: Json
      }
      release_lead: { Args: { p_business_id: number }; Returns: undefined }
      set_call_outcome: {
        Args: {
          p_call_id: number
          p_next_action?: string
          p_next_action_at?: string
          p_notes?: string
          p_outcome: Database["public"]["Enums"]["call_outcome"]
          p_status?: Database["public"]["Enums"]["lead_status"]
        }
        Returns: Json
      }
      set_lead_status: {
        Args: {
          p_business_id: number
          p_note?: string
          p_status: Database["public"]["Enums"]["lead_status"]
        }
        Returns: undefined
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      unsnooze_lead: {
        Args: { p_business_id: number; p_note?: string }
        Returns: undefined
      }
      whatsapp_precheck: { Args: { p_business_id: number }; Returns: Json }
    }
    Enums: {
      activity_kind:
        | "call"
        | "note"
        | "status_change"
        | "whatsapp"
        | "email"
        | "report_sent"
        | "meeting"
        | "task"
        | "import"
        | "report_opened"
        | "sms"
      call_outcome:
        | "connected"
        | "no_answer"
        | "busy"
        | "voicemail"
        | "gatekeeper"
        | "wrong_number"
        | "invalid_number"
        | "language_barrier"
        | "callback_requested"
        | "interested"
        | "not_interested"
        | "do_not_call"
        | "failed"
      capability_band: "critical" | "weak" | "average" | "strong" | "unknown"
      deal_stage: "open" | "proposal" | "negotiation" | "won" | "lost"
      lead_status:
        | "new"
        | "queued"
        | "attempted"
        | "contacted"
        | "callback"
        | "interested"
        | "not_interested"
        | "meeting_booked"
        | "proposal_sent"
        | "won"
        | "lost"
        | "unreachable"
        | "dnc"
      meeting_status:
        | "proposed"
        | "confirmed"
        | "completed"
        | "no_show"
        | "cancelled"
      outreach_channel:
        | "call"
        | "whatsapp"
        | "email"
        | "instagram"
        | "linkedin"
        | "facebook"
        | "other"
        | "sms"
      phone_kind: "mobile" | "landline" | "none"
      site_verdict: "OWN" | "CHAIN" | "PLATFORM"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      activity_kind: [
        "call",
        "note",
        "status_change",
        "whatsapp",
        "email",
        "report_sent",
        "meeting",
        "task",
        "import",
        "report_opened",
        "sms",
      ],
      call_outcome: [
        "connected",
        "no_answer",
        "busy",
        "voicemail",
        "gatekeeper",
        "wrong_number",
        "invalid_number",
        "language_barrier",
        "callback_requested",
        "interested",
        "not_interested",
        "do_not_call",
        "failed",
      ],
      capability_band: ["critical", "weak", "average", "strong", "unknown"],
      deal_stage: ["open", "proposal", "negotiation", "won", "lost"],
      lead_status: [
        "new",
        "queued",
        "attempted",
        "contacted",
        "callback",
        "interested",
        "not_interested",
        "meeting_booked",
        "proposal_sent",
        "won",
        "lost",
        "unreachable",
        "dnc",
      ],
      meeting_status: [
        "proposed",
        "confirmed",
        "completed",
        "no_show",
        "cancelled",
      ],
      outreach_channel: [
        "call",
        "whatsapp",
        "email",
        "instagram",
        "linkedin",
        "facebook",
        "other",
        "sms",
      ],
      phone_kind: ["mobile", "landline", "none"],
      site_verdict: ["OWN", "CHAIN", "PLATFORM"],
    },
  },
} as const

