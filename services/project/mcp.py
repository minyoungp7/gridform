"""Local stdio MCP bridge. The host selects one immutable version at launch."""
import argparse
from http.client import HTTPConnection, HTTPException
import json
import sys

from .assistant import ACTIONS

PROTOCOLS = ('2025-11-25','2025-06-18','2025-03-26','2024-11-05')


def invoke(config, name, args):
    if not isinstance(name,str) or name not in ACTIONS:
        return {'error':{'code':'UNKNOWN_TOOL','message':'Unknown action.'}}
    conn = HTTPConnection('127.0.0.1', config.port, timeout=60)
    try:
        body = json.dumps(dict(version=config.project_version,name=name,arguments=args),allow_nan=False)
        conn.request('POST','/api/assistant',body,{'Content-Type':'application/json'})
        response = conn.getresponse()
        data = json.loads(response.read())
        if not isinstance(data,dict):
            raise ValueError()
        for key in ('path','preview'):
            for obj in (data,data.get('baseline'),data.get('candidate')):
                if isinstance(obj,dict) and isinstance(obj.get(key),str) and obj[key].startswith('/api/'):
                    obj[key] = f'http://127.0.0.1:{config.port}'+obj[key]
        return data
    except (OSError,HTTPException,ValueError):
        return {'error':{'code':'SERVICE_UNAVAILABLE','message':'Start the local project service.'}}
    finally:
        conn.close()


def dispatch(config, msg):
    if not isinstance(msg,dict) or msg.get('jsonrpc')!='2.0' or not isinstance(msg.get('method'),str):
        return {'id':None,'error':{'code':-32600,'message':'Invalid request'}}
    if 'id' not in msg:
        return None
    key, method, params = msg['id'], msg['method'], msg.get('params',{})
    if not isinstance(params,dict):
        return {'id':key,'error':{'code':-32602,'message':'Invalid parameters'}}
    if method=='initialize':
        version = params.get('protocolVersion')
        result = dict(protocolVersion=version if version in PROTOCOLS else PROTOCOLS[0],
                      capabilities={'tools':{}},serverInfo=dict(name='gridform',version='0.5.0'),
                      instructions=f'Use project_version {config.project_version}. Local drafts require human review.')
    elif method=='ping':
        result = {}
    elif method=='tools/list':
        result = dict(tools=[dict(name=n,description=d,inputSchema=s) for n,(d,s) in ACTIONS.items()])
    elif method=='tools/call':
        data = invoke(config,params.get('name'),params.get('arguments',{}))
        result = dict(content=[dict(type='text',text=json.dumps(data))],structuredContent=data,isError='error' in data and 'status' not in data)
    else:
        return {'id':key,'error':{'code':-32601,'message':'Method not found'}}
    return {'id':key,'result':result}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8000,choices=range(1,65536),metavar='PORT')
    parser.add_argument('--project-version',default='formula-example')
    config = parser.parse_args()
    for line in sys.stdin.buffer:
        try:
            response = dispatch(config,json.loads(line))
        except (ValueError,RecursionError):
            response = {'id':None,'error':{'code':-32700,'message':'Parse error'}}
        if response is not None:
            print(json.dumps(dict(jsonrpc='2.0',**response)),flush=True)


if __name__=='__main__':
    main()
