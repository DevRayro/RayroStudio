-- Offline engine stub. No network or Roblox writes.
local count, prepared = %%COUNT%%, %%SEND%%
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
local game = {PlaceId = 0, GetService = function(_,id) return services[id] end}
services.RunService = {IsRunning=function() return false end}
services.Selection = {
    Set = function(_,list) selection = list selectedCount += 1 end,
    Get = function() return selection end
}
services.EncodingService = {Base64Decode = function(_,raw) return raw end}
services.SerializationService = {
    DeserializeInstancesAsync = function(_, buffer)
        assert(buffer ~= nil)
        restored += 1
        local mask = node("Accessory")
        mask.AccessoryType = 42
        mask.Handle = node("BasePart")
        mask.Handle.Mesh = node("SpecialMesh")
        mask.Handle.Mesh.MeshId = "rbxassetid://12345"
        mask.Handle.Mesh.TextureId = "rbxassetid://"..tostring(300+restored)
        mask.Handle.FaceCenterAttachment = node("Attachment")
        local config = node("Configuration")
        config.ThumbnailCameraTarget = node("ObjectValue")
        config.ThumbnailCameraTarget.Value = mask.Handle
        config.ThumbnailCameraValue = node("CFrameValue")
        mask.ThumbnailConfiguration = config
        table.insert(copies,mask)
        return {mask}
    end
}
local plugin = {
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
