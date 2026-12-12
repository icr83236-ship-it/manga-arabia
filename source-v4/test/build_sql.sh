#!/bin/bash
# يدمج ملفات sql في ملف واحد جاهز للصقه في Supabase
cd /home/claude/mw/v4/sql && cat [0-9]*.sql > /home/claude/mw/v4/schema.sql && wc -c /home/claude/mw/v4/schema.sql
