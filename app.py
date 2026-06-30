import os
import xml.etree.ElementTree as ET
import urllib.request
import urllib.error
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

# BigQuery Release Notes RSS Feed
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

def fetch_and_parse_feed():
    try:
        req = urllib.request.Request(
            FEED_URL, 
            headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AntigravityFeedReader/1.0'}
        )
        with urllib.request.urlopen(req, timeout=10) as response:
            xml_data = response.read()
        
        root = ET.fromstring(xml_data)
        
        # Atom namespace
        ns = {'atom': 'http://www.w3.org/2005/Atom'}
        
        entries = []
        for entry_node in root.findall('atom:entry', ns):
            title_node = entry_node.find('atom:title', ns)
            id_node = entry_node.find('atom:id', ns)
            updated_node = entry_node.find('atom:updated', ns)
            content_node = entry_node.find('atom:content', ns)
            
            title = title_node.text if title_node is not None else "No Title"
            entry_id = id_node.text if id_node is not None else ""
            updated = updated_node.text if updated_node is not None else ""
            content_html = content_node.text if content_node is not None else ""
            
            link = ""
            link_node = entry_node.find('atom:link[@rel="alternate"]', ns)
            if link_node is None:
                link_node = entry_node.find('atom:link', ns)
            if link_node is not None:
                link = link_node.attrib.get('href', '')
                
            entries.append({
                'id': entry_id,
                'title': title,
                'updated': updated,
                'link': link,
                'content': content_html
            })
            
        return entries, None
    except urllib.error.URLError as e:
        return [], f"Network error: Failed to reach the server. {e.reason}"
    except ET.ParseError as e:
        return [], f"XML parsing error: The feed format might have changed. {e}"
    except Exception as e:
        return [], f"Unexpected error: {str(e)}"

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/release-notes')
def get_release_notes():
    entries, error = fetch_and_parse_feed()
    if error:
        return jsonify({'error': error}), 500
    return jsonify({'entries': entries})

if __name__ == '__main__':
    app.run(debug=True, host='127.0.0.1', port=5000)
