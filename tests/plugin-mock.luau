-- Offline engine stub. No network or Roblox writes.
local count, prepared, dock = %%COUNT%%, %%SEND%%, %%DOCK%%
local Enum = {AccessoryType = {Face = 42}}
local services, callbacks, copies, selection = {}, {}, {}, {}
local selectedCount, dialogs, restored = 0, 0, 0
local function node(class)
    return {
        IsA = function(self, other) return class == other end,
        FindFirstChild = function(self, key) return self[key] end,
        GetDescendants = function(self) return self.descendants or {} end
    }
end
local workspace = {GetChildren = function() return copies end}
workspace.WaitForChild=function(_,key) if key=="RayroLocalAtelier" then return dock end end
local game = {PlaceId = 0, GetService = function(_,id) return services[id] end}
services.RunService = {IsRunning=function() return false end}
local deferred
local task={delay=function(_,callback) assert(not deferred) deferred=callback end}
local now = 0
local signal = "%%SIGNAL%%"
local reads = 0
task.wait=function(seconds) now += seconds end
services.HttpService = {RequestAsync=function(_,request)
    assert(request.Url=="https://studio-owner.tests.workers.dev/api/desktop/progress" and request.Method=="GET")
    assert(request.Headers["X-Rayro-Progress"]==string.rep("k",43))
    reads += 1
    if signal=="denied" then return {Success=false} end
    if signal=="bad" then return {Success=true,Body="101-00"} end
    if signal=="switch" then selection={copies[2]} end
    return {Success=true,Body=string.rep("1",math.min(count,reads))..string.rep("0",math.max(0,count-reads))}
end}
local os={clock=function() return now end}
local change
services.Selection = {
    Set = function(_,list) selection = list selectedCount += 1 if change then change() end end,
    SelectionChanged={Connect=function(_,fn)change=fn end},
    Get = function() return selection end
}
services.EncodingService = {Base64Decode = function(_,raw) return raw end}
services.SerializationService = {
    DeserializeInstancesAsync = function(_, buffer)
        assert(buffer ~= nil)
        restored += 1
        local mask = node("Accessory")
        mask.Name = "Mask "..restored
        mask.AccessoryType = 42
        mask.Handle = node("BasePart")
        mask.Handle.Clone = function()
            return {Destroy=function() end}
        end
        mask.Handle.Mesh = node("SpecialMesh")
        mask.Handle.Mesh.MeshId = "rbxassetid://12345"
        mask.Handle.Mesh.TextureId = "rbxassetid://"..tostring(300+restored)
        mask.Handle.FaceCenterAttachment = node("Attachment")
        local config = node("Configuration")
        config.ThumbnailCameraTarget = node("ObjectValue")
        config.ThumbnailCameraTarget.Value = mask.Handle
        config.ThumbnailCameraValue = node("CFrameValue")
        config.ThumbnailCameraValue.Value = {Position={},UpVector={}}
        mask.ThumbnailConfiguration = config
        table.insert(copies,mask)
        return {mask}
    end
}
local widget,controls={},{}
local function value(...) return {...} end
local DockWidgetPluginGuiInfo,Color3,UDim,UDim2,Vector3,CFrame=
    {new=value},{fromRGB=value},{new=value},{fromScale=value,fromOffset=value,new=value},
    {new=value,zero={}},{identity={},lookAt=value}
Enum.InitialDockState={Float=0}
Enum.Font={GothamBold=1,Gotham=2}
Enum.TextTruncate={AtEnd=0}
local Instance={
    new=function(class)
        local obj={}
        if class=="TextButton" then
            obj.MouseButton1Click={Connect=function(_,cb)obj.fire=cb end}
        end
        return setmetatable(obj,{__newindex=function(self,key,v)
            if key=="Name" then controls[v]=self end
            rawset(self,key,v)
        end})
    end
}
local plugin = {
    CreateDockWidgetPluginGuiAsync = function(_,id,config)
        assert(id=="RayroMaskQueue" and config[2]==true)
        widget.Enabled=true
        return widget
    end,
    CreateToolbar = function(_,name)
        assert(name == "Rayro")
        return {
            CreateButton = function(_,id)
                return {Click={Connect=function(_,callback) callbacks[id] = callback end}}
            end
        }
    end,
    SaveSelectedToRoblox = function() dialogs += 1 end,
}
do
%%CLI%%
end
do
%%TOOLBAR%%
end
assert(#copies == count and restored == count and selection[1]==copies[1])
local initial = 0
if dock and prepared then
    assert(deferred and dialogs==0)
    if %%CHANGE%% then selection={} end
    deferred()
    initial=%%CHANGE%% and 0 or (signal=="active" and count or 1)
    assert(dialogs==initial)
    assert(reads==(%%CHANGE%% and 0 or (signal=="active" and count or signal=="none" and 0 or 1)))
    now+=5
else
    assert(not deferred)
end
if dock then
    assert(callbacks.RayroPanel and widget.Enabled and controls.Preview.CurrentCamera)
    if prepared then assert(controls.OpenDialog) else assert(not controls.OpenDialog) end
    for i, mask in copies do
        controls["Pick"..i].fire()
        assert(selection[1]==mask)
        assert(controls.Name.Text==mask.Name)
        assert(string.find(controls.Detail.Text,tostring(300+i)))
        assert(controls.Preview.CurrentCamera.CFrame)
        if prepared then
            selection={copies[i%count+1]}
            if count==1 then selection={} end
            controls.OpenDialog.fire()
            assert(dialogs==initial+i-(count==1 and 1 or 0))
            controls["Pick"..i].fire()
            controls.OpenDialog.fire()
            controls.OpenDialog.fire()
            assert(dialogs==initial+i)
        end
    end
    widget.Enabled=false
    callbacks.RayroPanel()
    assert(widget.Enabled)
    assert(restored==count)
    return
end
assert(not callbacks.RayroPanel)
for index, mask in copies do
    assert(mask.Parent == workspace)
    callbacks["RayroSelect"..index]()
    assert(#selection == 1 and selection[1] == mask)
    assert(restored == count)
    if prepared then
        callbacks.RayroSave()
        assert(dialogs == index)
    else
        assert(not callbacks.RayroSave and dialogs == 0)
    end
end
if prepared then
    selection = {}
    callbacks.RayroSave()
    selection = {copies[1], copies[1]}
    callbacks.RayroSave()
    selection = {copies[1]}
    copies[1].descendants = {node("LuaSourceContainer")}
    callbacks.RayroSave()
    copies[1].descendants = {}
    copies[1].Handle.Mesh.TextureId = "rbxassetid://8"
    callbacks.RayroSave()
    assert(dialogs == count)
end
